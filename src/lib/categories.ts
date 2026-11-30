export type CatDef = { id: string; group: "FOOD" | "ATTRACTIONS" | "NATURE" | "ACTIVITIES"; label: string; types?: string[]; text?: string; maxPrice?: number };

export const DISCOVERY_CATEGORIES: CatDef[] = [
  { id: "restaurants", group: "FOOD", label: "Restaurants", types: ["restaurant"] },
  { id: "local_food", group: "FOOD", label: "Local food", text: "authentic local food" },
  { id: "street_food", group: "FOOD", label: "Street food", text: "street food hawker stalls" },
  { id: "cafes", group: "FOOD", label: "Cafes", types: ["cafe", "coffee_shop"] },
  { id: "bakeries", group: "FOOD", label: "Bakeries", types: ["bakery"] },
  { id: "desserts", group: "FOOD", label: "Desserts", types: ["dessert_shop", "ice_cream_shop", "dessert_restaurant"] },
  { id: "bars", group: "FOOD", label: "Bars", types: ["bar", "pub"] },
  { id: "budget_food", group: "FOOD", label: "Budget restaurants", types: ["restaurant"], maxPrice: 1 },
  { id: "fine_dining", group: "FOOD", label: "Fine dining", types: ["fine_dining_restaurant"] },
  { id: "famous_dishes", group: "FOOD", label: "Famous local dishes", text: "famous local dishes must try" },

  { id: "landmarks", group: "ATTRACTIONS", label: "Landmarks", types: ["tourist_attraction", "landmark"] },
  { id: "historical", group: "ATTRACTIONS", label: "Historical sites", types: ["historical_landmark", "monument", "historical_place"] },
  { id: "museums", group: "ATTRACTIONS", label: "Museums", types: ["museum", "art_gallery"] },
  { id: "cultural", group: "ATTRACTIONS", label: "Cultural attractions", types: ["cultural_landmark", "cultural_center", "performing_arts_theater"] },
  { id: "religious", group: "ATTRACTIONS", label: "Religious sites", types: ["place_of_worship", "hindu_temple", "buddhist_temple", "church", "mosque"] },
  { id: "architecture", group: "ATTRACTIONS", label: "Architecture", text: "notable architecture buildings" },
  { id: "photo_spots", group: "ATTRACTIONS", label: "Photography spots", text: "best photography spots viewpoints" },

  { id: "mountains", group: "NATURE", label: "Mountains", text: "mountain peak" },
  { id: "hiking", group: "NATURE", label: "Hiking", types: ["hiking_area"] },
  { id: "waterfalls", group: "NATURE", label: "Waterfalls", text: "waterfall" },
  { id: "beaches", group: "NATURE", label: "Beaches", types: ["beach"] },
  { id: "lakes", group: "NATURE", label: "Lakes", text: "lake" },
  { id: "parks", group: "NATURE", label: "Parks", types: ["park", "national_park", "botanical_garden", "garden"] },
  { id: "viewpoints", group: "NATURE", label: "Scenic viewpoints", text: "scenic viewpoint lookout" },
  { id: "wildlife", group: "NATURE", label: "Wildlife", types: ["zoo", "aquarium", "wildlife_park", "wildlife_refuge"] },
  { id: "outdoor", group: "NATURE", label: "Outdoor activities", text: "outdoor activities adventure" },

  { id: "theme_parks", group: "ACTIVITIES", label: "Theme parks", types: ["amusement_park", "water_park", "theme_park"] },
  { id: "adventure", group: "ACTIVITIES", label: "Adventure", text: "adventure activities" },
  { id: "shopping", group: "ACTIVITIES", label: "Shopping", types: ["shopping_mall", "department_store"] },
  { id: "markets", group: "ACTIVITIES", label: "Markets", text: "local market" },
  { id: "entertainment", group: "ACTIVITIES", label: "Entertainment", types: ["movie_theater", "night_club", "performing_arts_theater", "casino"] },
  { id: "sports", group: "ACTIVITIES", label: "Sports", types: ["stadium", "sports_complex", "sports_activity_location"] },
  { id: "unique", group: "ACTIVITIES", label: "Unique local experiences", text: "unique local experiences tours" },
];
export const CATEGORY_BY_ID = Object.fromEntries(DISCOVERY_CATEGORIES.map((c) => [c.id, c]));

export const GROUP_DEFAULTS: Record<string, string[]> = {
  FOOD: ["restaurants", "local_food", "cafes"], ATTRACTIONS: ["landmarks", "museums", "historical"],
  NATURE: ["parks", "beaches", "viewpoints"], ACTIVITIES: ["theme_parks", "markets", "entertainment"],
};
