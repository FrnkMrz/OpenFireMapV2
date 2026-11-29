// Leaflet kommt als klassisches <script> (window.L, siehe app.js). Module, die "leaflet" importieren (Leaflet-Anbindung
// von MapLibre), bekommen über den Alias in vite.config.mjs dieses Objekt statt eines zweiten Leaflet im Bundle.
const L = window.L;
export default L;
