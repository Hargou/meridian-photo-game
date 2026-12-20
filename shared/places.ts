import { haversineKm } from './scoring';

export interface Place {
  name: string;
  lat: number;
  lng: number;
  kind: 'city' | 'landmark';
  aliases?: string[];
}

export const PLACES: Place[] = [
  { name: 'Paris, France', lat: 48.8566, lng: 2.3522, kind: 'city' },
  { name: 'Lyon, France', lat: 45.764, lng: 4.8357, kind: 'city' },
  { name: 'Marseille, France', lat: 43.2965, lng: 5.3698, kind: 'city' },
  { name: 'London, United Kingdom', lat: 51.5074, lng: -0.1278, kind: 'city', aliases: ['london'] },
  { name: 'Edinburgh, United Kingdom', lat: 55.9533, lng: -3.1883, kind: 'city' },
  { name: 'Dublin, Ireland', lat: 53.3498, lng: -6.2603, kind: 'city' },
  { name: 'Amsterdam, Netherlands', lat: 52.3676, lng: 4.9041, kind: 'city' },
  { name: 'Brussels, Belgium', lat: 50.8503, lng: 4.3517, kind: 'city' },
  { name: 'Berlin, Germany', lat: 52.52, lng: 13.405, kind: 'city' },
  { name: 'Munich, Germany', lat: 48.1351, lng: 11.582, kind: 'city' },
  { name: 'Vienna, Austria', lat: 48.2082, lng: 16.3738, kind: 'city' },
  { name: 'Prague, Czechia', lat: 50.0755, lng: 14.4378, kind: 'city' },
  { name: 'Budapest, Hungary', lat: 47.4979, lng: 19.0402, kind: 'city' },
  { name: 'Warsaw, Poland', lat: 52.2297, lng: 21.0122, kind: 'city' },
  { name: 'Krakow, Poland', lat: 50.0647, lng: 19.945, kind: 'city' },
  { name: 'Rome, Italy', lat: 41.9028, lng: 12.4964, kind: 'city' },
  { name: 'Milan, Italy', lat: 45.4642, lng: 9.19, kind: 'city' },
  { name: 'Venice, Italy', lat: 45.4408, lng: 12.3155, kind: 'city' },
  { name: 'Florence, Italy', lat: 43.7696, lng: 11.2558, kind: 'city' },
  { name: 'Madrid, Spain', lat: 40.4168, lng: -3.7038, kind: 'city' },
  { name: 'Barcelona, Spain', lat: 41.3874, lng: 2.1686, kind: 'city' },
  { name: 'Lisbon, Portugal', lat: 38.7223, lng: -9.1393, kind: 'city' },
  { name: 'Porto, Portugal', lat: 41.1579, lng: -8.6291, kind: 'city' },
  { name: 'Athens, Greece', lat: 37.9838, lng: 23.7275, kind: 'city' },
  { name: 'Santorini, Greece', lat: 36.3932, lng: 25.4615, kind: 'city' },
  { name: 'Dubrovnik, Croatia', lat: 42.6507, lng: 18.0944, kind: 'city' },
  { name: 'Split, Croatia', lat: 43.5081, lng: 16.4402, kind: 'city' },
  { name: 'Copenhagen, Denmark', lat: 55.6761, lng: 12.5683, kind: 'city' },
  { name: 'Stockholm, Sweden', lat: 59.3293, lng: 18.0686, kind: 'city' },
  { name: 'Oslo, Norway', lat: 59.9139, lng: 10.7522, kind: 'city' },
  { name: 'Helsinki, Finland', lat: 60.1699, lng: 24.9384, kind: 'city' },
  { name: 'Reykjavik, Iceland', lat: 64.1466, lng: -21.9426, kind: 'city' },
  { name: 'Zurich, Switzerland', lat: 47.3769, lng: 8.5417, kind: 'city' },
  { name: 'Geneva, Switzerland', lat: 46.2044, lng: 6.1432, kind: 'city' },
  { name: 'Moscow, Russia', lat: 55.7558, lng: 37.6173, kind: 'city' },
  { name: 'Saint Petersburg, Russia', lat: 59.9311, lng: 30.3609, kind: 'city' },
  { name: 'Istanbul, Türkiye', lat: 41.0082, lng: 28.9784, kind: 'city', aliases: ['istanbul turkey'] },
  { name: 'New York, United States', lat: 40.7128, lng: -74.006, kind: 'city', aliases: ['nyc', 'new york city'] },
  { name: 'Los Angeles, United States', lat: 34.0522, lng: -118.2437, kind: 'city', aliases: ['la', 'l.a.'] },
  { name: 'San Francisco, United States', lat: 37.7749, lng: -122.4194, kind: 'city', aliases: ['sf'] },
  { name: 'Seattle, United States', lat: 47.6062, lng: -122.3321, kind: 'city' },
  { name: 'Chicago, United States', lat: 41.8781, lng: -87.6298, kind: 'city' },
  { name: 'Boston, United States', lat: 42.3601, lng: -71.0589, kind: 'city' },
  { name: 'Washington, United States', lat: 38.9072, lng: -77.0369, kind: 'city', aliases: ['dc', 'washington dc'] },
  { name: 'Miami, United States', lat: 25.7617, lng: -80.1918, kind: 'city' },
  { name: 'New Orleans, United States', lat: 29.9511, lng: -90.0715, kind: 'city' },
  { name: 'Austin, United States', lat: 30.2672, lng: -97.7431, kind: 'city' },
  { name: 'Denver, United States', lat: 39.7392, lng: -104.9903, kind: 'city' },
  { name: 'Honolulu, United States', lat: 21.3069, lng: -157.8583, kind: 'city' },
  { name: 'Anchorage, United States', lat: 61.2181, lng: -149.9003, kind: 'city' },
  { name: 'Toronto, Canada', lat: 43.6532, lng: -79.3832, kind: 'city' },
  { name: 'Vancouver, Canada', lat: 49.2827, lng: -123.1207, kind: 'city' },
  { name: 'Montreal, Canada', lat: 45.5017, lng: -73.5673, kind: 'city' },
  { name: 'Mexico City, Mexico', lat: 19.4326, lng: -99.1332, kind: 'city' },
  { name: 'Cancún, Mexico', lat: 21.1619, lng: -86.8515, kind: 'city', aliases: ['cancun'] },
  { name: 'Havana, Cuba', lat: 23.1136, lng: -82.3666, kind: 'city' },
  { name: 'Rio de Janeiro, Brazil', lat: -22.9068, lng: -43.1729, kind: 'city', aliases: ['rio'] },
  { name: 'São Paulo, Brazil', lat: -23.5558, lng: -46.6396, kind: 'city', aliases: ['sao paulo'] },
  { name: 'Buenos Aires, Argentina', lat: -34.6037, lng: -58.3816, kind: 'city' },
  { name: 'Lima, Peru', lat: -12.0464, lng: -77.0428, kind: 'city' },
  { name: 'Cusco, Peru', lat: -13.5319, lng: -71.9675, kind: 'city' },
  { name: 'Santiago, Chile', lat: -33.4489, lng: -70.6693, kind: 'city' },
  { name: 'Bogotá, Colombia', lat: 4.711, lng: -74.0721, kind: 'city', aliases: ['bogota'] },
  { name: 'Quito, Ecuador', lat: -0.1807, lng: -78.4678, kind: 'city' },
  { name: 'Tokyo, Japan', lat: 35.6762, lng: 139.6503, kind: 'city' },
  { name: 'Kyoto, Japan', lat: 35.0116, lng: 135.7681, kind: 'city' },
  { name: 'Osaka, Japan', lat: 34.6937, lng: 135.5023, kind: 'city' },
  { name: 'Seoul, South Korea', lat: 37.5665, lng: 126.978, kind: 'city' },
  { name: 'Beijing, China', lat: 39.9042, lng: 116.4074, kind: 'city' },
  { name: 'Shanghai, China', lat: 31.2304, lng: 121.4737, kind: 'city' },
  { name: 'Hong Kong', lat: 22.3193, lng: 114.1694, kind: 'city' },
  { name: 'Taipei, Taiwan', lat: 25.033, lng: 121.5654, kind: 'city' },
  { name: 'Bangkok, Thailand', lat: 13.7563, lng: 100.5018, kind: 'city' },
  { name: 'Singapore', lat: 1.3521, lng: 103.8198, kind: 'city' },
  { name: 'Jakarta, Indonesia', lat: -6.2088, lng: 106.8456, kind: 'city' },
  { name: 'Manila, Philippines', lat: 14.5995, lng: 120.9842, kind: 'city' },
  { name: 'Hanoi, Vietnam', lat: 21.0278, lng: 105.8342, kind: 'city' },
  { name: 'Mumbai, India', lat: 19.076, lng: 72.8777, kind: 'city' },
  { name: 'Delhi, India', lat: 28.6139, lng: 77.209, kind: 'city', aliases: ['new delhi'] },
  { name: 'Jaipur, India', lat: 26.9124, lng: 75.7873, kind: 'city' },
  { name: 'Agra, India', lat: 27.1767, lng: 78.0081, kind: 'city' },
  { name: 'Bengaluru, India', lat: 12.9716, lng: 77.5946, kind: 'city', aliases: ['bangalore'] },
  { name: 'Kolkata, India', lat: 22.5726, lng: 88.3639, kind: 'city' },
  { name: 'Dubai, United Arab Emirates', lat: 25.2048, lng: 55.2708, kind: 'city' },
  { name: 'Tel Aviv, Israel', lat: 32.0853, lng: 34.7818, kind: 'city' },
  { name: 'Jerusalem, Israel', lat: 31.7683, lng: 35.2137, kind: 'city' },
  { name: 'Amman, Jordan', lat: 31.9454, lng: 35.9284, kind: 'city' },
  { name: 'Kathmandu, Nepal', lat: 27.7172, lng: 85.324, kind: 'city' },
  { name: 'Colombo, Sri Lanka', lat: 6.9271, lng: 79.8612, kind: 'city' },
  { name: 'Cairo, Egypt', lat: 30.0444, lng: 31.2357, kind: 'city' },
  { name: 'Marrakech, Morocco', lat: 31.6295, lng: -7.9811, kind: 'city' },
  { name: 'Casablanca, Morocco', lat: 33.5731, lng: -7.5898, kind: 'city' },
  { name: 'Tunis, Tunisia', lat: 36.8065, lng: 10.1815, kind: 'city' },
  { name: 'Lagos, Nigeria', lat: 6.5244, lng: 3.3792, kind: 'city' },
  { name: 'Accra, Ghana', lat: 5.6037, lng: -0.187, kind: 'city' },
  { name: 'Nairobi, Kenya', lat: -1.2921, lng: 36.8219, kind: 'city' },
  { name: 'Addis Ababa, Ethiopia', lat: 9.032, lng: 38.7469, kind: 'city' },
  { name: 'Cape Town, South Africa', lat: -33.9249, lng: 18.4241, kind: 'city' },
  { name: 'Johannesburg, South Africa', lat: -26.2041, lng: 28.0473, kind: 'city' },
  { name: 'Sydney, Australia', lat: -33.8688, lng: 151.2093, kind: 'city' },
  { name: 'Melbourne, Australia', lat: -37.8136, lng: 144.9631, kind: 'city' },
  { name: 'Cairns, Australia', lat: -16.9186, lng: 145.7781, kind: 'city' },
  { name: 'Auckland, New Zealand', lat: -36.8509, lng: 174.7645, kind: 'city' },
  { name: 'Queenstown, New Zealand', lat: -45.0312, lng: 168.6626, kind: 'city' },
  { name: 'Eiffel Tower, Paris', lat: 48.85837, lng: 2.294481, kind: 'landmark', aliases: ['eiffel'] },
  { name: 'Louvre Museum, Paris', lat: 48.8606, lng: 2.3376, kind: 'landmark', aliases: ['louvre'] },
  { name: 'Notre-Dame, Paris', lat: 48.853, lng: 2.3499, kind: 'landmark', aliases: ['notre dame'] },
  { name: 'Sacré-Cœur, Paris', lat: 48.8867, lng: 2.3431, kind: 'landmark', aliases: ['sacre coeur', 'montmartre'] },
  { name: 'Palace of Versailles', lat: 48.8049, lng: 2.1204, kind: 'landmark', aliases: ['versailles'] },
  { name: 'Mont Saint-Michel, France', lat: 48.6361, lng: -1.5115, kind: 'landmark' },
  { name: 'Big Ben, London', lat: 51.5007, lng: -0.1246, kind: 'landmark', aliases: ['elizabeth tower', 'big ben'] },
  { name: 'London Eye', lat: 51.5033, lng: -0.1195, kind: 'landmark' },
  { name: 'Tower Bridge, London', lat: 51.5055, lng: -0.0754, kind: 'landmark' },
  { name: 'Stonehenge, England', lat: 51.1789, lng: -1.8262, kind: 'landmark' },
  { name: 'Edinburgh Castle', lat: 55.9486, lng: -3.1999, kind: 'landmark' },
  { name: 'Cliffs of Moher, Ireland', lat: 52.9715, lng: -9.4309, kind: 'landmark' },
  { name: 'Colosseum, Rome', lat: 41.8902, lng: 12.4922, kind: 'landmark', aliases: ['coliseum'] },
  { name: 'Trevi Fountain, Rome', lat: 41.9009, lng: 12.4833, kind: 'landmark' },
  { name: 'Leaning Tower of Pisa', lat: 43.723, lng: 10.3966, kind: 'landmark', aliases: ['pisa'] },
  { name: 'Florence Cathedral', lat: 43.7731, lng: 11.256, kind: 'landmark', aliases: ['duomo florence'] },
  { name: "St Mark's Square, Venice", lat: 45.4341, lng: 12.3388, kind: 'landmark', aliases: ['piazza san marco', 'st marks'] },
  { name: 'Rialto Bridge, Venice', lat: 45.438, lng: 12.3359, kind: 'landmark' },
  { name: 'Sagrada Família, Barcelona', lat: 41.4036, lng: 2.1744, kind: 'landmark', aliases: ['sagrada familia'] },
  { name: 'Park Güell, Barcelona', lat: 41.4145, lng: 2.1527, kind: 'landmark', aliases: ['park guell'] },
  { name: 'Alhambra, Granada', lat: 37.1761, lng: -3.5881, kind: 'landmark' },
  { name: 'Acropolis, Athens', lat: 37.9715, lng: 23.7257, kind: 'landmark', aliases: ['parthenon'] },
  { name: 'Oia, Santorini', lat: 36.4618, lng: 25.3753, kind: 'landmark', aliases: ['oia'] },
  { name: 'Blue Mosque, Istanbul', lat: 41.0054, lng: 28.9768, kind: 'landmark' },
  { name: 'Hagia Sophia, Istanbul', lat: 41.0086, lng: 28.9802, kind: 'landmark' },
  { name: 'Charles Bridge, Prague', lat: 50.0865, lng: 14.4114, kind: 'landmark' },
  { name: 'Brandenburg Gate, Berlin', lat: 52.5163, lng: 13.3777, kind: 'landmark' },
  { name: 'Neuschwanstein Castle, Germany', lat: 47.5576, lng: 10.7498, kind: 'landmark' },
  { name: 'Anne Frank House, Amsterdam', lat: 52.3752, lng: 4.884, kind: 'landmark' },
  { name: 'Atomium, Brussels', lat: 50.8949, lng: 4.3415, kind: 'landmark' },
  { name: 'Little Mermaid, Copenhagen', lat: 55.6929, lng: 12.5993, kind: 'landmark' },
  { name: 'Hallgrímskirkja, Reykjavík', lat: 64.1416, lng: -21.9268, kind: 'landmark', aliases: ['hallgrimskirkja'] },
  { name: 'Blue Lagoon, Iceland', lat: 63.8804, lng: -22.4495, kind: 'landmark' },
  { name: 'Statue of Liberty, New York', lat: 40.6892, lng: -74.0445, kind: 'landmark' },
  { name: 'Empire State Building, New York', lat: 40.7484, lng: -73.9857, kind: 'landmark' },
  { name: 'Times Square, New York', lat: 40.758, lng: -73.9855, kind: 'landmark' },
  { name: 'Central Park, New York', lat: 40.7829, lng: -73.9654, kind: 'landmark' },
  { name: 'Golden Gate Bridge, San Francisco', lat: 37.8199, lng: -122.4783, kind: 'landmark', aliases: ['golden gate'] },
  { name: 'Grand Canyon, Arizona', lat: 36.1069, lng: -112.1129, kind: 'landmark' },
  { name: 'Niagara Falls', lat: 43.0799, lng: -79.0747, kind: 'landmark' },
  { name: 'Lake Louise, Canada', lat: 51.4254, lng: -116.1773, kind: 'landmark' },
  { name: 'Chichén Itzá, Mexico', lat: 20.6843, lng: -88.5678, kind: 'landmark', aliases: ['chichen itza'] },
  { name: 'Teotihuacan, Mexico', lat: 19.6925, lng: -98.8438, kind: 'landmark' },
  { name: 'Christ the Redeemer, Rio de Janeiro', lat: -22.9519, lng: -43.2105, kind: 'landmark', aliases: ['corcovado', 'cristo redentor'] },
  { name: 'Machu Picchu, Peru', lat: -13.1631, lng: -72.545, kind: 'landmark' },
  { name: 'Iguazu Falls', lat: -25.6953, lng: -54.4367, kind: 'landmark', aliases: ['iguazu', 'iguaçu'] },
  { name: 'Taj Mahal, Agra', lat: 27.1751, lng: 78.0421, kind: 'landmark' },
  { name: 'India Gate, Delhi', lat: 28.6129, lng: 77.2295, kind: 'landmark' },
  { name: 'Gateway of India, Mumbai', lat: 18.922, lng: 72.8347, kind: 'landmark' },
  { name: 'Shibuya Crossing, Tokyo', lat: 35.6595, lng: 139.7006, kind: 'landmark', aliases: ['shibuya'] },
  { name: 'Sensō-ji, Tokyo', lat: 35.7148, lng: 139.7967, kind: 'landmark', aliases: ['senso-ji', 'sensoji', 'asakusa'] },
  { name: 'Mount Fuji, Japan', lat: 35.3606, lng: 138.7274, kind: 'landmark', aliases: ['fuji'] },
  { name: 'Fushimi Inari, Kyoto', lat: 34.9671, lng: 135.7727, kind: 'landmark', aliases: ['fushimi', 'inari'] },
  { name: 'Kinkaku-ji, Kyoto', lat: 35.0394, lng: 135.7292, kind: 'landmark', aliases: ['golden pavilion'] },
  { name: 'Gyeongbokgung, Seoul', lat: 37.5796, lng: 126.977, kind: 'landmark' },
  { name: 'Forbidden City, Beijing', lat: 39.9163, lng: 116.3972, kind: 'landmark' },
  { name: 'Great Wall at Mutianyu', lat: 40.4319, lng: 116.5704, kind: 'landmark', aliases: ['great wall', 'mutianyu'] },
  { name: 'Taipei 101', lat: 25.034, lng: 121.5645, kind: 'landmark' },
  { name: 'Victoria Peak, Hong Kong', lat: 22.2759, lng: 114.1455, kind: 'landmark', aliases: ['the peak'] },
  { name: 'Marina Bay Sands, Singapore', lat: 1.2834, lng: 103.8607, kind: 'landmark' },
  { name: 'Gardens by the Bay, Singapore', lat: 1.2816, lng: 103.8636, kind: 'landmark' },
  { name: 'Petronas Towers, Kuala Lumpur', lat: 3.1578, lng: 101.7118, kind: 'landmark', aliases: ['petronas', 'kuala lumpur'] },
  { name: 'Angkor Wat, Cambodia', lat: 13.4125, lng: 103.867, kind: 'landmark' },
  { name: 'Ha Long Bay, Vietnam', lat: 20.9101, lng: 107.1839, kind: 'landmark' },
  { name: 'Burj Khalifa, Dubai', lat: 25.1972, lng: 55.2744, kind: 'landmark' },
  { name: 'Petra, Jordan', lat: 30.3285, lng: 35.4444, kind: 'landmark' },
  { name: 'Pyramids of Giza', lat: 29.9792, lng: 31.1342, kind: 'landmark', aliases: ['giza', 'great pyramid'] },
  { name: 'Great Sphinx, Giza', lat: 29.9753, lng: 31.1376, kind: 'landmark', aliases: ['sphinx'] },
  { name: 'Jemaa el-Fna, Marrakech', lat: 31.6258, lng: -7.9892, kind: 'landmark', aliases: ['jemaa', 'djemma'] },
  { name: 'Hassan II Mosque, Casablanca', lat: 33.6085, lng: -7.6328, kind: 'landmark' },
  { name: 'Table Mountain, Cape Town', lat: -33.9628, lng: 18.4098, kind: 'landmark' },
  { name: 'Victoria Falls', lat: -17.9244, lng: 25.8572, kind: 'landmark' },
  { name: 'Sydney Opera House', lat: -33.8568, lng: 151.2153, kind: 'landmark', aliases: ['opera house'] },
  { name: 'Sydney Harbour Bridge', lat: -33.8523, lng: 151.2108, kind: 'landmark', aliases: ['harbour bridge'] },
  { name: 'Uluru, Australia', lat: -25.3444, lng: 131.0369, kind: 'landmark', aliases: ['ayers rock'] },
  { name: 'Milford Sound, New Zealand', lat: -44.6414, lng: 167.8974, kind: 'landmark' },
];

export interface PlaceHit {
  name: string;
  lat: number;
  lng: number;
  kind: Place['kind'];
}

function fold(value: string): string {
  return value
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

export function searchPlaces(query: string, limit = 6): PlaceHit[] {
  const q = fold(query);
  if (q.length < 2) return [];
  const tokens = q.split(' ').filter(Boolean);
  const ranked: { score: number; place: Place }[] = [];
  for (const place of PLACES) {
    const hay = [fold(place.name), ...(place.aliases ?? []).map(fold)];
    let score = 0;
    if (hay.some((h) => h === q)) score = 100;
    else if (hay.some((h) => h.startsWith(q))) score = 80;
    else if (hay.some((h) => h.includes(q))) score = 60;
    else if (tokens.length > 1 && tokens.every((t) => hay.some((h) => h.includes(t)))) score = 50;
    if (score) ranked.push({ score, place });
  }
  ranked.sort((a, b) => b.score - a.score || a.place.name.length - b.place.name.length);
  return ranked.slice(0, limit).map(({ place }) => ({
    name: place.name,
    lat: place.lat,
    lng: place.lng,
    kind: place.kind,
  }));
}

export function describePin(lat: number, lng: number): string {
  let bestLand: { place: Place; d: number } | null = null;
  let bestCity: { place: Place; d: number } | null = null;
  for (const place of PLACES) {
    const d = haversineKm({ lat, lng }, place);
    if (place.kind === 'landmark') {
      if (!bestLand || d < bestLand.d) bestLand = { place, d };
    } else if (!bestCity || d < bestCity.d) {
      bestCity = { place, d };
    }
  }
  if (bestLand && bestLand.d <= 1.2) return bestLand.place.name;
  if (bestCity && bestCity.d <= 35) return bestCity.place.name;
  if (bestCity && bestCity.d <= 120) return `Near ${bestCity.place.name}`;
  if (bestLand && bestLand.d <= 25) return `Near ${bestLand.place.name}`;
  return '';
}
