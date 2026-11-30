/** Decodes an encoded polyline (precision 5, as returned by OSRM) into lat/lng points. */
export function decodePolyline(str: string): { lat: number; lng: number }[] {
  let index = 0, lat = 0, lng = 0; const out: { lat: number; lng: number }[] = [];
  while (index < str.length) {
    for (const axis of [0, 1]) {
      let shift = 0, result = 0, b: number;
      do { b = str.charCodeAt(index++) - 63; result |= (b & 0x1f) << shift; shift += 5; } while (b >= 0x20);
      const d = result & 1 ? ~(result >> 1) : result >> 1;
      if (axis === 0) lat += d; else lng += d;
    }
    out.push({ lat: lat / 1e5, lng: lng / 1e5 });
  }
  return out;
}
