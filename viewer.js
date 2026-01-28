let scene, camera, renderer, controls, ifcLoader, raycaster, mouse;
let ifcModel;
let csvByGlobalId = {};

const STATUS_COLORS = {
  "In uitvoering": 0xffd700,
  "Afgerond": 0x4caf50,
  "Probleem": 0xff5252,
  "Onbekend": 0xbdbdbd
};

init();
animate();

function init() {
  const container = document.getElementById("viewer-container");

  scene = new THREE.Scene();
  scene.background = new THREE.Color(0x202020);

  const width = container.clientWidth;
  const height = container.clientHeight;

  camera = new THREE.PerspectiveCamera(60, width / height, 0.1, 1000);
  camera.position.set(10, 10, 10);

  renderer = new THREE.WebGLRenderer({ antialias: true });
  renderer.setSize(width, height);
  container.appendChild(renderer.domElement);

  controls = new THREE.OrbitControls(camera, renderer.domElement);

  const light1 = new THREE.DirectionalLight(0xffffff, 1);
  light1.position.set(10, 20, 10);
  scene.add(light1);

  const light2 = new THREE.AmbientLight(0xffffff, 0.4);
  scene.add(light2);

  const grid = new THREE.GridHelper(50, 50);
  scene.add(grid);

  raycaster = new THREE.Raycaster();
  mouse = new THREE.Vector2();

  ifcLoader = new IFCLoader.IFCLoader();
  ifcLoader.ifcManager.setWasmPath("https://unpkg.com/web-ifc@0.0.46/");

  window.addEventListener("resize", onWindowResize);
  renderer.domElement.addEventListener("click", onClick);

  document.getElementById("ifc-input").addEventListener("change", onIFCUpload);
  document.getElementById("csv-input").addEventListener("change", onCSVUpload);
  document.getElementById("reset-camera").addEventListener("click", fitToModel);
}

function onWindowResize() {
  const container = document.getElementById("viewer-container");
  const width = container.clientWidth;
  const height = container.clientHeight;
  camera.aspect = width / height;
  camera.updateProjectionMatrix();
  renderer.setSize(width, height);
}

function animate() {
  requestAnimationFrame(animate);
  renderer.render(scene, camera);
}

function onIFCUpload(event) {
  const file = event.target.files[0];
  if (!file) return;

  const reader = new FileReader();
  reader.onload = (e) => {
    const arrayBuffer = e.target.result;
    const uint8Array = new Uint8Array(arrayBuffer);

    if (ifcModel) {
      scene.remove(ifcModel);
      ifcModel = null;
    }

    ifcLoader.parse(uint8Array, (model) => {
      ifcModel = model;
      scene.add(ifcModel);
      fitToModel();
      applyColorsFromCSV();
    });
  };
  reader.readAsArrayBuffer(file);
}

function onCSVUpload(event) {
  const file = event.target.files[0];
  if (!file) return;

  Papa.parse(file, {
    header: true,
    skipEmptyLines: true,
    complete: (results) => {
      csvByGlobalId = {};
      results.data.forEach((row) => {
        const gid = row.GlobalId?.trim();
        if (!gid) return;
        csvByGlobalId[gid] = {
          Status: row.Status || "Onbekend",
          Kosten: row.Kosten || ""
        };
      });
      applyColorsFromCSV();
    }
  });
}

function applyColorsFromCSV() {
  if (!ifcModel || !csvByGlobalId) return;

  const manager = ifcLoader.ifcManager;
  const modelID = ifcModel.modelID;

  colorWholeModel(STATUS_COLORS["Onbekend"]);

  const expressIDs = manager.getAllItemsOfType(modelID, 0, true);

  expressIDs.forEach((id) => {
    const props = manager.getItemProperties(modelID, id, true);
    const gid = props.GlobalId?.value;
    if (!gid) return;

    const csvRow = csvByGlobalId[gid];
    if (!csvRow) return;

    const status = csvRow.Status || "Onbekend";
    const color = STATUS_COLORS[status] ?? STATUS_COLORS["Onbekend"];

    colorItem(modelID, id, color);
  });
}

function colorWholeModel(color) {
  if (!ifcModel) return;
  ifcLoader.ifcManager.createSubset({
    modelID: ifcModel.modelID,
    ids: [],
    removePrevious: true,
    material: new THREE.MeshLambertMaterial({ color }),
    scene,
    customID: "csv-coloring"
  });
}

function colorItem(modelID, expressID, color) {
  ifcLoader.ifcManager.createSubset({
    modelID,
    ids: [expressID],
    removePrevious: false,
    material: new THREE.MeshLambertMaterial({ color }),
    scene,
    customID: "csv-coloring"
  });
}

function onClick(event) {
  if (!ifcModel) return;

  const rect = renderer.domElement.getBoundingClientRect();
  mouse.x = ((event.clientX - rect.left) / rect.width) * 2 - 1;
  mouse.y = -((event.clientY - rect.top) / rect.height) * 2 + 1;

  raycaster.setFromCamera(mouse, camera);
  const intersects = raycaster.intersectObject(ifcModel, true);
  if (!intersects.length) return;

  const face = intersects[0];
  const manager = ifcLoader.ifcManager;
  const modelID = ifcModel.modelID;

  const expressID = manager.getExpressId(face.object, face.faceIndex);

  const props = manager.getItemProperties(modelID, expressID, true);
  showIFCProps(props);

  const gid = props.GlobalId?.value;
  if (gid && csvByGlobalId[gid]) {
    showCSVData(gid, csvByGlobalId[gid]);
  } else {
    showCSVData(null, null);
  }
}

function showIFCProps(props) {
  const el = document.getElementById("props");
  if (!props) {
    el.textContent = "Geen selectie.";
    return;
  }
  let text = "";
  Object.keys(props).forEach((key) => {
    const val = props[key];
    if (val && typeof val === "object" && "value" in val) {
      text += `${key}: ${val.value}\n`;
    }
  });
  el.textContent = text || "Geen eigenschappen gevonden.";
}

function showCSVData(gid, data) {
  const el = document.getElementById("csv-data");
  if (!gid || !data) {
    el.textContent = "Geen CSV‑data voor dit element.";
    return;
  }
  el.textContent =
    `GlobalId: ${gid}\n` +
    `Status: ${data.Status}\n` +
    `Kosten: ${data.Kosten}`;
}

function fitToModel() {
  if (!ifcModel) return;
  const box = new THREE.Box3().setFromObject(ifcModel);
  const center = box.getCenter(new THREE.Vector3());
  const size = box.getSize(new THREE.Vector3());

  const maxDim = Math.max(size.x, size.y, size.z);
  const distance = maxDim * 2;

  camera.position.set(center.x + distance, center.y + distance, center.z + distance);
  camera.lookAt(center);
}
