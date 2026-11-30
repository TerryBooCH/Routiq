export const mapsDirections = (p: { lat: number; lng: number; googlePlaceId?: string | null }) =>
  `https://www.google.com/maps/dir/?api=1&destination=${p.lat},${p.lng}${p.googlePlaceId ? `&destination_place_id=${encodeURIComponent(p.googlePlaceId)}` : ""}`;
export const mapsPlace = (p: { lat: number; lng: number; name?: string; googlePlaceId?: string | null }) =>
  p.googlePlaceId ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(p.name ?? "")}&query_place_id=${encodeURIComponent(p.googlePlaceId)}` : `https://www.google.com/maps/search/?api=1&query=${p.lat},${p.lng}`;
