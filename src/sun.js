// Solar position (degrees) for a latitude, day of year and local solar hour; the house's front bearing maps it to world axes.
import * as THREE from './vendor/three.module.js?v=fbf429f';
export function solarPosition(latDeg, dayOfYear, hour) {
  const lat = latDeg * Math.PI / 180;
  const decl = 23.44 * Math.PI / 180 * Math.sin(2 * Math.PI * (284 + dayOfYear) / 365);
  const ha = (hour - 12) * 15 * Math.PI / 180;
  const sinAlt = Math.sin(lat) * Math.sin(decl) + Math.cos(lat) * Math.cos(decl) * Math.cos(ha);
  const alt = Math.asin(sinAlt);
  const cosAz = (Math.sin(decl) - Math.sin(lat) * sinAlt) / (Math.cos(lat) * Math.cos(alt));
  let az = Math.acos(Math.max(-1, Math.min(1, cosAz)));
  if (ha > 0) az = 2 * Math.PI - az; // afternoon: west of south
  return { altitude: alt, azimuth: az }; // azimuth clockwise from north
}
// World-space unit vector toward a compass bearing (radians) given the front-of-house bearing (radians).
// World +z points toward the street (front bearing); world +x is to the right when seen from the street.
export function bearingToWorld(bearing, frontBearing) {
  const rel = bearing - frontBearing;
  return new THREE.Vector3(-Math.sin(rel), 0, Math.cos(rel));
}
export function sunDirection(cfg, dayOfYear, hour, frontBearingDeg) {
  const { altitude, azimuth } = solarPosition(cfg.latitude, dayOfYear, hour);
  const h = bearingToWorld(azimuth, frontBearingDeg * Math.PI / 180);
  return { dir: new THREE.Vector3(h.x * Math.cos(altitude), Math.sin(altitude), h.z * Math.cos(altitude)), altitude, azimuth };
}
