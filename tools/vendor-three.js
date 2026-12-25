// Liste de ce que le jeu utilise de three.js. Pour régénérer vendor/three.js :
//   npm install && npm run vendor
export {
  AdditiveBlending, BoxGeometry, BufferAttribute, BufferGeometry, CanvasTexture, CapsuleGeometry,
  CircleGeometry, Color, ConeGeometry, CubicBezierCurve3, CylinderGeometry, DirectionalLight, DoubleSide,
  ExtrudeGeometry, Group, HemisphereLight, InstancedMesh, LatheGeometry, Mesh, MeshBasicMaterial,
  MeshStandardMaterial, Object3D, PMREMGenerator, Path, PCFShadowMap, PerspectiveCamera, Plane,
  PlaneGeometry, PointLight, Points, PointsMaterial, QuadraticBezierCurve3, Quaternion, Ray, Raycaster, RingGeometry, SRGBColorSpace,
  ACESFilmicToneMapping, Scene, Shape, SphereGeometry, Spherical, Sprite, SpriteMaterial, TorusGeometry, TubeGeometry, Vector2, Vector3, WebGLRenderer,
  Euler, Matrix4, CatmullRomCurve3, Fog,
} from 'three';
export { OrbitControls } from 'three/addons/controls/OrbitControls.js';
export { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
export { toCreasedNormals } from 'three/addons/utils/BufferGeometryUtils.js';
