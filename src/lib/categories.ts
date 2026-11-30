export type CatDef = {
  id: string; group: "FOOD" | "ATTRACTIONS" | "NATURE" | "ACTIVITIES"; label: string;
  /** OpenStreetMap tag filters (`key=a|b` clauses, optionally AND-ed with ` & key` / ` & key=value`) used with the Overpass API */
  osm: string[];
};

export const DISCOVERY_CATEGORIES: CatDef[] = [
  { id: "restaurants", group: "FOOD", label: "Restaurants", osm: ["amenity=restaurant"] },
  { id: "local_food", group: "FOOD", label: "Local food", osm: ["amenity=restaurant|food_court"] },
  { id: "street_food", group: "FOOD", label: "Street food", osm: ["amenity=food_court|fast_food|street_vendor"] },
  { id: "cafes", group: "FOOD", label: "Cafes", osm: ["amenity=cafe"] },
  { id: "bakeries", group: "FOOD", label: "Bakeries", osm: ["shop=bakery", "shop=pastry"] },
  { id: "desserts", group: "FOOD", label: "Desserts", osm: ["amenity=ice_cream", "shop=ice_cream|confectionery|chocolate"] },
  { id: "bars", group: "FOOD", label: "Bars", osm: ["amenity=bar|pub|biergarten"] },
  { id: "budget_food", group: "FOOD", label: "Budget eats", osm: ["amenity=fast_food|food_court"] },
  { id: "fine_dining", group: "FOOD", label: "Fine dining", osm: ["amenity=restaurant & stars", "amenity=restaurant & michelin"] },
  { id: "famous_dishes", group: "FOOD", label: "Cuisine-tagged restaurants", osm: ["amenity=restaurant & cuisine"] },

  { id: "landmarks", group: "ATTRACTIONS", label: "Landmarks", osm: ["tourism=attraction|artwork", "historic=monument|memorial"] },
  { id: "historical", group: "ATTRACTIONS", label: "Historical sites", osm: ["historic=castle|fort|ruins|archaeological_site|monument|palace|manor|city_gate"] },
  { id: "museums", group: "ATTRACTIONS", label: "Museums", osm: ["tourism=museum|gallery"] },
  { id: "cultural", group: "ATTRACTIONS", label: "Cultural attractions", osm: ["amenity=theatre|arts_centre|cinema", "tourism=gallery"] },
  { id: "religious", group: "ATTRACTIONS", label: "Religious sites", osm: ["amenity=place_of_worship"] },
  { id: "architecture", group: "ATTRACTIONS", label: "Architecture", osm: ["historic=building|castle|palace|manor", "tourism=attraction & building"] },
  { id: "photo_spots", group: "ATTRACTIONS", label: "Viewpoints & photo spots", osm: ["tourism=viewpoint"] },

  { id: "mountains", group: "NATURE", label: "Mountains", osm: ["natural=peak|volcano"] },
  { id: "hiking", group: "NATURE", label: "Hiking", osm: ["information=guidepost", "highway=trailhead", "tourism=alpine_hut|wilderness_hut"] },
  { id: "waterfalls", group: "NATURE", label: "Waterfalls", osm: ["waterway=waterfall"] },
  { id: "beaches", group: "NATURE", label: "Beaches", osm: ["natural=beach"] },
  { id: "lakes", group: "NATURE", label: "Lakes", osm: ["natural=water & water=lake"] },
  { id: "parks", group: "NATURE", label: "Parks", osm: ["leisure=park|garden|nature_reserve", "boundary=national_park"] },
  { id: "viewpoints", group: "NATURE", label: "Scenic viewpoints", osm: ["tourism=viewpoint"] },
  { id: "wildlife", group: "NATURE", label: "Wildlife", osm: ["tourism=zoo|aquarium"] },
  { id: "outdoor", group: "NATURE", label: "Outdoor activities", osm: ["leisure=sports_centre|water_park|marina|golf_course", "sport=climbing|surfing|diving"] },

  { id: "theme_parks", group: "ACTIVITIES", label: "Theme parks", osm: ["tourism=theme_park", "leisure=water_park"] },
  { id: "adventure", group: "ACTIVITIES", label: "Adventure", osm: ["sport=climbing|surfing|diving|skiing|kayak", "leisure=trampoline_park|miniature_golf"] },
  { id: "shopping", group: "ACTIVITIES", label: "Shopping", osm: ["shop=mall|department_store"] },
  { id: "markets", group: "ACTIVITIES", label: "Markets", osm: ["amenity=marketplace"] },
  { id: "entertainment", group: "ACTIVITIES", label: "Entertainment", osm: ["amenity=cinema|theatre|nightclub|casino"] },
  { id: "sports", group: "ACTIVITIES", label: "Sports", osm: ["leisure=stadium|sports_centre|swimming_pool"] },
  { id: "unique", group: "ACTIVITIES", label: "Unique experiences", osm: ["tourism=attraction & wikidata"] },
];
export const CATEGORY_BY_ID = Object.fromEntries(DISCOVERY_CATEGORIES.map((c) => [c.id, c]));

export const GROUP_DEFAULTS: Record<string, string[]> = {
  FOOD: ["restaurants", "cafes"], ATTRACTIONS: ["landmarks", "museums"],
  NATURE: ["parks", "beaches"], ACTIVITIES: ["markets", "entertainment"],
};
