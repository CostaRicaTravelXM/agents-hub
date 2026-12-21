/**
 * The 22 Travel Essentials collections, written from
 * "TravelXM Amazon Product Collections Strategy" (18 Dec 2026). Every product,
 * priority, reason and rule comes from that document; nothing is added.
 *
 * This file feeds scripts/build-travel-essentials-seed.mts, which writes the
 * seed migration. After the seed has run, staff edit the collections in
 * Admin > Travel Essentials, and this file is no longer the source of truth.
 */
import type { Guide, Layer, Priority } from "../lib/hub/essentials.ts";

export type SeedCollection = {
  slug: string;
  title: string;
  layer: Layer;
  /** One line on the card. */
  description: string;
  /** The sentence under the title on the collection's page. */
  intro: string;
  image_key: string | null;
  image_alt: string | null;
  guide: Guide;
};

const p = (name: string, priority: Priority, why: string, keywords: string) => ({ name, priority, why, keywords });

/* Luggage and safety notes, worded once and reused where they apply. */
const CARRY_ON_BATTERIES = "Power banks and spare lithium batteries must travel in your carry-on bag, never in checked luggage.";
const LIQUIDS = "Liquids over 3.4 oz (100 ml), such as sunscreen, repellent and after-sun, go in checked bags.";
const SMALL_PLANES = "Small domestic flights, for example to Tortuguero, Osa or the Southern Caribbean airstrips, have tight weight limits. Choose soft-sided, lightweight items.";

const TROPICAL = "tropical-weather-ready";
const BEACH = "coastal-days-beach-kit";

const cover = (file: string) => `/photos/travel-essentials/${file}`;

export const collections: SeedCollection[] = [
  /* ================================================================ general */
  {
    slug: "pura-vida-travel-essentials",
    title: "Pura Vida Travel Essentials",
    layer: "general",
    description: "Smart, compact basics that keep a multi-stop trip organized.",
    intro: "Smart, compact basics that keep your Costa Rica trip organized from the airport to the rainforest lodge.",
    image_key: cover("pura-vida-travel-essentials.jpg"),
    image_alt: "A traveler with a canvas backpack and a hat pointing the way through tropical forest",
    guide: {
      setting: [
        "A Costa Rica trip is rarely one hotel. Most itineraries move between two, three or four places, with road transfers of three to five hours, shuttles, and sometimes a small domestic plane. The air is humid, so anything damp stays damp unless it is kept apart.",
        "TravelXM's local team chose this list for exactly that kind of trip: several stops, domestic flights and humid weather. It is the list that suits almost every traveler, whatever the itinerary.",
      ],
      sections: [
        {
          heading: "Packing the bag",
          body: "Start with how the suitcase is organized, because it will be opened and closed in every hotel.",
          products: [
            p("Packing cubes set", "essential", "They keep clothes in order when you move between two to four hotels, so you unpack one cube and not the whole bag.", "packing cubes set lightweight travel"),
            p("Compression laundry bag", "essential", "In humid weather, damp and worn clothes need to stay away from the clean ones. This bag keeps them apart.", "travel laundry bag compression waterproof"),
            p("Waterproof document organizer", "essential", "It protects the passport, tickets and insurance papers from rain and sweat.", "waterproof travel document organizer passport"),
            p("TSA-approved toiletry bottles", "recommended", "They let you bring the products you prefer and stay inside the carry-on limits.", "TSA approved silicone travel bottles leakproof"),
          ],
        },
        {
          heading: "On the move",
          body: "Bags are handed over often on this kind of trip: at the airport, on shuttles, on small planes and at the lodge.",
          products: [
            p("Packable daypack (20 L)", "essential", "It folds into the luggage and comes out every day, for tours, hikes and beach days.", "packable daypack 20L lightweight water resistant"),
            p("TSA-approved luggage locks", "recommended", "They secure checked bags, and they work on lodge lockers too.", "TSA approved luggage lock 2 pack"),
            p("Durable luggage tags", "recommended", "They make a bag quick to pick out on shuttles and small planes.", "durable luggage tags with privacy cover"),
          ],
        },
        {
          heading: "For extra comfort",
          body: "Two extras for travelers with long travel days or a small-plane leg on the itinerary.",
          products: [
            p("Memory foam travel pillow", "optional", "Comfort on long flights and on road transfers of three to five hours.", "memory foam travel neck pillow compact"),
            p("Soft-sided duffel (40 to 60 L)", "optional", "It fits the weight and size limits on small domestic flights, where a hard suitcase can be a problem.", "soft sided travel duffel bag 50L"),
          ],
        },
      ],
      skip: ["Basic toiletries are cheaper and easier to buy once you are in Costa Rica."],
      luggage: [SMALL_PLANES, LIQUIDS],
      note: "",
      pairs: [TROPICAL, "healthy-traveler-care-kit", "connected-traveler-gadgets"],
    },
  },
  {
    slug: TROPICAL,
    title: "Tropical Weather Ready",
    layer: "general",
    description: "Light, quick-dry gear for heat, humidity and sudden showers.",
    intro: "Sun one hour, rain the next. Lightweight, quick-dry gear for Costa Rica's heat, humidity and tropical showers, in both dry and green season.",
    image_key: cover("tropical-weather-ready.jpg"),
    image_alt: "Palm trees leaning over a beach with turquoise water under a cloudy sky",
    guide: {
      setting: [
        "Costa Rica's weather changes within the same day: strong sun, then a downpour, then sun again. Afternoon showers are common all year, and most of all from May to November, the green season. From December to April, the dry season, sun and heat matter more.",
        "Between showers the air stays hot and humid. Everything on this list is light and dries fast.",
      ],
      sections: [
        {
          heading: "When the rain comes",
          body: "It usually arrives in the afternoon, quickly and heavily, and passes.",
          products: [
            p("Packable rain jacket", "essential", "Afternoon showers are common year-round, especially from May to November. A jacket that packs small is always with you when one starts.", "packable rain jacket lightweight waterproof"),
            p("Backpack rain cover", "recommended", "It keeps what is inside the daypack dry during a sudden downpour.", "backpack rain cover waterproof 20-35L"),
            p("Reusable silica gel packs", "optional", "They absorb moisture inside camera and electronics bags.", "rechargeable silica gel packs moisture absorber"),
          ],
        },
        {
          heading: "Under the sun, among the insects",
          body: "Long sleeves and long pants sound warm, but in quick-dry fabric they are the cooler and safer choice.",
          products: [
            p("Moisture-wicking UPF shirts", "essential", "They protect from the sun and dry fast in heat and humidity.", "UPF 50 long sleeve shirt quick dry"),
            p("Picaridin or DEET insect repellent", "essential", "It protects against mosquitoes in the lowlands, on the coasts and in the rainforest.", "picaridin insect repellent 20 percent spray"),
            p("Quick-dry hiking pants", "recommended", "They dry fast after rain and protect the legs from insects and plants.", "quick dry convertible hiking pants"),
            p("Anti-chafe balm", "recommended", "It prevents chafing from heat, humidity and long walks.", "anti chafe balm stick"),
          ],
        },
        {
          heading: "Keeping hydrated",
          body: "Heat and active days take more water out of a traveler than they expect.",
          products: [
            p("Insulated water bottle", "essential", "It keeps water cold in a hot climate and cuts down on plastic.", "insulated stainless steel water bottle 24 oz"),
            p("Electrolyte powder packets", "recommended", "They help prevent dehydration in the heat and on active days.", "electrolyte powder packets travel sugar free"),
          ],
        },
      ],
      skip: ["Bottled water is cheaper and easier to buy locally. Bring the bottle, not the water."],
      luggage: [LIQUIDS],
      note: "Pack for the season: rain gear matters most in green season (May to November), and sun and heat items in dry season (December to April).",
      pairs: ["pura-vida-travel-essentials", BEACH, "healthy-traveler-care-kit"],
    },
  },
  {
    slug: BEACH,
    title: "Coastal Days Beach Kit",
    layer: "general",
    description: "Safe, comfortable beach days with ocean-friendly sun protection.",
    intro: "Everything for safe, comfortable days on Costa Rica's Pacific and Caribbean beaches, with ocean-friendly sun protection.",
    image_key: cover("coastal-days-beach-kit.jpg"),
    image_alt: "A wide, empty beach with clear water and green hills under a deep blue sky",
    guide: {
      setting: [
        "Nearly every Costa Rica itinerary includes beach time, on the Pacific, the Caribbean or both. The tropical sun is strong, most of all at midday, and the light bounces off water and sand.",
        "The beaches themselves ask for some care: rocks, shells and sand hot enough to hurt bare feet. And a phone on a beach or a boat is one splash away from trouble.",
      ],
      sections: [
        {
          heading: "Protection from the sun",
          body: "The sun is the first thing to plan for.",
          products: [
            p("Reef-safe mineral sunscreen (SPF 50)", "essential", "The tropical sun is strong, and mineral formulas are gentler on coral reefs.", "reef safe mineral sunscreen SPF 50 zinc"),
            p("Wide-brim UPF hat", "essential", "It shades the face and neck in the intense midday sun.", "wide brim UPF 50 sun hat packable"),
            p("Polarized sunglasses", "recommended", "They cut the glare on water and sand.", "polarized sunglasses UV400"),
            p("Children's UPF swim set", "optional", "Full-coverage sun protection for kids.", "kids UPF 50 swimsuit long sleeve"),
          ],
        },
        {
          heading: "In and near the water",
          body: "Two small things that prevent the most common beach-day problems.",
          products: [
            p("Water shoes", "essential", "They protect the feet from rocks, shells and hot sand.", "water shoes quick dry men women"),
            p("Waterproof phone pouch", "essential", "It keeps the phone safe at the beach and on boat tours.", "waterproof phone pouch lanyard IPX8"),
          ],
        },
        {
          heading: "Settling in on the sand",
          body: "For the hours between swims.",
          products: [
            p("Sand-free beach blanket", "recommended", "It is light, packs small and shakes clean.", "sand free beach blanket compact"),
            p("Microfiber travel towel", "optional", "It dries fast, for the tours and beaches where towels are not provided.", "microfiber quick dry beach towel large"),
          ],
        },
      ],
      skip: [
        "Ordinary beach towels are cheaper to buy locally. The microfiber towel here is only for tours and beaches where none is provided.",
        "Life jackets and snorkel vests are supplied by the operator on boat and water tours.",
      ],
      luggage: [LIQUIDS],
      note: "",
      pairs: [TROPICAL, "healthy-traveler-care-kit", "slow-days-beach-relaxation"],
    },
  },
  {
    slug: "healthy-traveler-care-kit",
    title: "Healthy Traveler Care Kit",
    layer: "general",
    description: "Sun recovery, bite relief, first aid and motion-sickness help.",
    intro: "Personal care for a comfortable trip: sun recovery, bite relief, small first-aid needs and motion sickness on winding roads and boats.",
    image_key: cover("healthy-traveler-care-kit.jpg"),
    image_alt: "Hands packing small bottles and personal care items into a blue hanging toiletry bag",
    guide: {
      setting: [
        "The problems that spoil a day in Costa Rica are small and common: a sunburn, a row of mosquito bites, a blister, a queasy stomach on a mountain road or a boat transfer.",
        "This kit is about having the fix in the bag when that happens, so it costs ten minutes and not an afternoon.",
      ],
      sections: [
        {
          heading: "On the road and on the water",
          body: "Mountain roads wind, and many transfers are by boat.",
          products: [
            p("Motion-sickness bands or tablets", "essential", "Mountain roads and boat transfers can cause nausea.", "motion sickness wristband / non drowsy motion sickness tablets"),
            p("Hand sanitizer and wipes", "recommended", "For clean hands on tours, on transfers and at roadside stops.", "travel hand sanitizer and antibacterial wipes"),
          ],
        },
        {
          heading: "After a day outside",
          body: "Sun, insects and long walks leave their marks by evening.",
          products: [
            p("Compact travel first-aid kit", "essential", "It covers blisters, cuts and scrapes on active days.", "compact travel first aid kit"),
            p("After-sun aloe gel", "recommended", "It soothes sunburn after beach and tour days.", "aloe vera after sun gel travel size"),
            p("Bite relief stick or gel", "recommended", "Quick relief for mosquito and ant bites.", "insect bite itch relief stick"),
            p("SPF lip balm", "recommended", "It protects the lips from sun and wind.", "SPF 30 lip balm"),
          ],
        },
        {
          heading: "For longer trips",
          body: "Three extras that earn their place on a stay of more than a few days.",
          products: [
            p("Antifungal foot powder", "optional", "It helps prevent foot problems in wet, humid conditions.", "antifungal foot powder travel"),
            p("Weekly pill organizer", "optional", "It keeps medicines in order across time zones and hotel changes.", "weekly pill organizer travel waterproof"),
            p("Laundry detergent sheets", "optional", "For washing quick-dry clothes in the sink on longer trips.", "travel laundry detergent sheets"),
          ],
        },
      ],
      skip: ["Basic toiletries are cheaper and easier to buy locally."],
      luggage: [LIQUIDS],
      note: "",
      pairs: [TROPICAL, BEACH, "pura-vida-travel-essentials"],
    },
  },
  {
    slug: "connected-traveler-gadgets",
    title: "Connected Traveler Gadgets",
    layer: "general",
    description: "Compact tech that keeps phones charged and bags tracked.",
    intro: "Compact tech that keeps phones charged, bags tracked and devices working during long touring days.",
    image_key: cover("connected-traveler-gadgets.jpg"),
    image_alt: "A traveler using a phone over an open suitcase with sunglasses and a passport holder",
    guide: {
      setting: [
        "A touring day in Costa Rica is long, and the phone is the camera, the map and the ticket. A full day of touring and photos drains it.",
        "Back at the hotel there is a second problem: eco-lodges and older hotels often have only one or two outlets in the room.",
      ],
      sections: [
        {
          heading: "Power all day",
          body: "The two items almost every traveler ends up needing.",
          products: [
            p("Power bank (10,000 mAh)", "essential", "A full day of touring and photos drains a phone. It travels in the carry-on only.", "power bank 10000mAh slim USB C"),
            p("Multi-port USB-C charger", "essential", "It charges several devices from one outlet, and lodges often have few outlets.", "GaN USB C charger 3 port compact"),
            p("Compact travel power strip", "recommended", "It adds outlets in eco-lodges and older hotels.", "travel power strip USB compact"),
          ],
        },
        {
          heading: "Keeping track of things",
          body: "For connecting flights, boats, bridges and viewpoints.",
          products: [
            p("Luggage tracker", "recommended", "It locates bags across connecting flights and transfers.", "luggage tracker tag Bluetooth"),
            p("Phone lanyard or tether", "recommended", "It prevents a dropped phone on boats, bridges and viewpoints.", "phone lanyard crossbody tether"),
            p("Cable organizer pouch", "optional", "It keeps chargers and cables dry and in one place.", "travel cable organizer pouch waterproof"),
          ],
        },
        {
          heading: "Depending on where you come from",
          body: "Not everyone needs these two.",
          products: [
            p("Plug adapter Type A/B", "optional", "Visitors from Europe, the UK and South America need one. Plugs from the US and Canada work as they are.", "plug adapter type A B USA"),
            p("Noise-cancelling earbuds", "optional", "For rest on flights and long transfers.", "noise cancelling earbuds travel"),
          ],
        },
      ],
      skip: ["Travelers from the US and Canada do not need a plug adapter: their plugs fit Costa Rica's outlets."],
      luggage: [CARRY_ON_BATTERIES],
      note: "",
      pairs: ["pura-vida-travel-essentials", "wings-wildlife-birdwatching-photography"],
    },
  },

  /* ================================================================ regions */
  {
    slug: "guanacaste-sun-surf-coast",
    title: "Guanacaste Sun & Surf Coast",
    layer: "region",
    description: "Stay cool in Costa Rica's sunniest, driest region.",
    intro: "Costa Rica's sunniest, driest region: golden beaches, luxury resorts, road trips and volcano hot springs.",
    image_key: "/photos/guanacaste-playa-hermosa-atardecer.jpg",
    image_alt: "Sunset over the bay at Playa Hermosa, Guanacaste",
    guide: {
      setting: [
        "Guanacaste is the main resort region and the way in through Liberia airport. It is the sunniest and driest part of the country, with golden beaches, resorts, road trips and the volcano hot springs and mud baths of Rincón de la Vieja.",
        "What the region asks for is simple: staying cool, and protection from strong sun and from the dust that dry-season roads raise.",
      ],
      sections: [
        {
          heading: "In the dry-season heat",
          body: "The heat is the first thing travelers notice, most of all families and older travelers.",
          products: [
            p("Cooling towel", "essential", "Instant relief in Guanacaste's dry-season heat.", "cooling towel for neck sports"),
            p("Neck gaiter (UPF)", "recommended", "It protects from sun and from dust on dry-season roads and ATV tours.", "UPF 50 neck gaiter face cover"),
            p("Portable neck fan", "recommended", "Hands-free cooling, good for families and older travelers.", "portable neck fan rechargeable bladeless"),
          ],
        },
        {
          heading: "Evenings and mud baths",
          body: "Two things to wear, for two very different moments.",
          products: [
            p("Breathable linen shirt or dress", "recommended", "A cool outfit that suits a resort on warm evenings.", "linen button down shirt men / linen sundress women"),
            p("Dark old swimsuit", "recommended", "The volcanic mud baths at Rincón de la Vieja can stain light fabrics.", "dark swimsuit one piece / dark swim trunks"),
          ],
        },
        {
          heading: "With a rental car",
          body: "Many travelers explore Guanacaste by road. These are for them.",
          products: [
            p("Cooler backpack", "optional", "It keeps drinks cold on beach and road-trip days.", "insulated cooler backpack leakproof 20 can"),
            p("Car phone mount", "optional", "Hands-free navigation for travelers with a rental car.", "car phone mount vent universal"),
            p("Windshield sunshade", "optional", "It keeps the rental car cool when parked at the beach.", "car windshield sunshade foldable"),
          ],
        },
      ],
      skip: [],
      luggage: [],
      note: "",
      pairs: [TROPICAL, BEACH, "pura-vida-surf-kit", "slow-days-beach-relaxation"],
    },
  },
  {
    slug: "arenal-volcano-hot-springs",
    title: "Arenal Volcano & Hot Springs",
    layer: "region",
    description: "Gear for daily rain, slippery trails and evenings in the hot springs.",
    intro: "Rainforest, waterfalls and thermal pools under Arenal Volcano.",
    image_key: "/photos/fortuna-lago-arenal-volcan.jpg",
    image_alt: "Arenal Volcano rising above the lake",
    guide: {
      setting: [
        "Arenal is one of the most-booked regions in Costa Rica: rainforest, waterfalls and thermal pools under the volcano. It rains here most days, the trails are slippery, and the air is humid enough that clothes do not dry on their own.",
        "The evenings are spent in the hot springs, moving between pools on wet paths and stairs, and then packing a wet swimsuit for the next hotel.",
      ],
      sections: [
        {
          heading: "An evening in the hot springs",
          body: "Almost every visitor ends at least one day in the thermal pools.",
          products: [
            p("Slip-resistant pool slides", "essential", "Safe footing on the wet paths and stairs of the hot springs.", "non slip shower slides quick dry"),
            p("Wet/dry swimsuit bag", "essential", "It carries wet swimwear after the hot springs without soaking the luggage.", "wet dry bag swimsuit waterproof"),
            p("Microfiber cover-up robe", "recommended", "Warmth when you move between thermal pools at night.", "microfiber swim cover up robe travel"),
            p("Leave-in hair conditioner", "optional", "It protects hair from the mineral-rich thermal water.", "leave in conditioner spray travel size"),
            p("Waterproof fitness watch", "optional", "It tracks time and steps in the water and on the trails.", "waterproof fitness watch swimming 50m"),
          ],
        },
        {
          heading: "Rain and mud, every day",
          body: "Plan for wet clothes and muddy shoes, and for a way to deal with both.",
          products: [
            p("Portable clothesline", "recommended", "It air-dries clothes in humid, rainy weather.", "portable travel clothesline elastic"),
            p("Rain-proof shoe bags", "recommended", "They keep muddy shoes away from clean clothes.", "waterproof shoe bags travel"),
            p("Compact travel umbrella", "optional", "Useful in town and on the paved hanging-bridge paths.", "compact travel umbrella windproof"),
          ],
        },
      ],
      skip: [],
      luggage: [LIQUIDS],
      note: "",
      pairs: [TROPICAL, BEACH, "trail-ready-hiking-trekking", "fly-through-the-canopy-ziplining"],
    },
  },
  {
    slug: "monteverde-cloud-forest",
    title: "Monteverde Cloud Forest",
    layer: "region",
    description: "Layers for a cool, misty, windy forest at 1,400 m.",
    intro: "Cool, misty and windy at about 1,400 m. Layers keep travelers comfortable on hanging bridges, coffee tours and night walks.",
    image_key: "/photos/monteverde-puente-colgante-canopy.jpg",
    image_alt: "A hanging bridge through the canopy of the Monteverde cloud forest",
    guide: {
      setting: [
        "Monteverde surprises people. It sits at about 1,400 m, and it is cool, misty and windy. It is the place travelers are most often underprepared for, because of its cooler climate.",
        "The mist is driven by wind and gets into everything: regular pants soak through, and glasses and camera lenses fog over. Evenings and early mornings are noticeably cooler than the rest of the trip.",
      ],
      sections: [
        {
          heading: "Layers for the cool air",
          body: "The answer is layers that can go on and come off through the day, on hanging bridges and coffee tours.",
          products: [
            p("Packable fleece jacket", "essential", "Evenings and early mornings are noticeably cooler here.", "packable fleece jacket lightweight"),
            p("Merino base-layer top", "recommended", "It stays warm even when it is damp from the mist.", "merino wool base layer top lightweight"),
            p("Packable down vest", "optional", "Light warmth that compresses into a daypack.", "packable puffer vest lightweight"),
          ],
        },
        {
          heading: "Mist, wind and wet trails",
          body: "Staying dry from the waist down matters as much as the jacket.",
          products: [
            p("Rain pants", "recommended", "Wind-driven mist and rain soak regular pants.", "packable rain pants waterproof"),
            p("Wool hiking socks", "recommended", "Warm, dry feet on wet trails.", "merino wool hiking socks"),
            p("Anti-fog lens wipes", "recommended", "Glasses and camera lenses fog up in the mist.", "anti fog lens wipes glasses"),
          ],
        },
        {
          heading: "On a night walk",
          body: "Night tours and windy viewpoints are where the cold is felt most.",
          products: [
            p("Lightweight beanie", "optional", "Comfort on windy viewpoints and night tours.", "lightweight beanie running"),
            p("Thin touchscreen gloves", "optional", "Warm hands while you use a phone on a night tour.", "lightweight touchscreen gloves"),
          ],
        },
      ],
      skip: [],
      luggage: [],
      note: "",
      pairs: [TROPICAL, "into-the-rainforest-jungle-adventures", "fly-through-the-canopy-ziplining", "wings-wildlife-birdwatching-photography"],
    },
  },
  {
    slug: "manuel-antonio-coast-park",
    title: "Manuel Antonio Coast & Park",
    layer: "region",
    description: "For heat, curious monkeys and the park's rules on food and plastic.",
    intro: "Rainforest meets beach in one of Costa Rica's most visited national parks.",
    image_key: "/photos/manuel-antonio-playa-palmeras.jpg",
    image_alt: "A beach lined with palm trees in Manuel Antonio",
    guide: {
      setting: [
        "In Manuel Antonio the rainforest runs straight down to the sand, inside one of Costa Rica's most visited national parks. The park trails lead directly to the beaches, so a visit is a walk and a swim in one.",
        "Three things shape what to bring. The trails are hot and humid. The monkeys and raccoons are curious and open any bag left unsecured on the beach. And the park has rules about food and single-use plastic.",
      ],
      sections: [
        {
          heading: "On the park trails",
          body: "A walk through the forest, with wildlife overhead and the beach at the end.",
          products: [
            p("Collapsible silicone water bottle", "recommended", "The park restricts single-use plastics. This one packs flat when it is empty.", "collapsible silicone water bottle"),
            p("Lightweight trail sandals", "recommended", "The park trails lead directly to beaches, so one pair does both.", "hiking sandals women men lightweight"),
            p("Compact 10x25 binoculars", "recommended", "For spotting sloths and monkeys. Good for kids and families.", "compact binoculars 10x25 kids adults"),
            p("Kids' picaridin repellent", "recommended", "Gentle, family-friendly protection against bugs.", "picaridin lotion kids insect repellent"),
            p("Misting fan bottle", "optional", "It cools you down on the humid park trails.", "misting fan water bottle"),
          ],
        },
        {
          heading: "On the beach, with monkeys nearby",
          body: "Whatever is left open on the sand will be inspected.",
          products: [
            p("Zippered water-resistant beach tote", "essential", "Monkeys and raccoons open unsecured bags on the beach. A zipper stops them.", "zippered beach tote bag waterproof"),
            p("Waterproof crossbody pouch", "recommended", "It keeps the phone, cash and room key on your body.", "waterproof crossbody bag small"),
            p("Sarong or pareo", "optional", "A beach cover-up, a towel and shade in one.", "sarong pareo beach wrap"),
          ],
        },
      ],
      skip: [],
      luggage: [LIQUIDS],
      note: "Check Manuel Antonio National Park's current visitor rules before travel. The food and items allowed inside change over time.",
      pairs: [TROPICAL, BEACH, "wings-wildlife-birdwatching-photography", "into-the-rainforest-jungle-adventures"],
    },
  },
  {
    slug: "tortuguero-canals-turtles",
    title: "Tortuguero Canals & Turtles",
    layer: "region",
    description: "Pack light and waterproof for canals, lodges and turtle walks.",
    intro: "Reached only by boat or small plane, Tortuguero is one of Costa Rica's wettest regions.",
    image_key: "/photos/tortuguero-canales-palmeras-aereo.jpg",
    image_alt: "Palm forest and canals of Tortuguero seen from the air",
    guide: {
      setting: [
        "There is no road to Tortuguero. Travelers arrive by boat or by small plane, and their luggage rides in an open boat. It is one of the wettest regions in Costa Rica, with constant humidity: socks rarely dry.",
        "The days are canal tours and rainforest lodges beside protected canals and wetlands. The nights are for guided walks to see turtles nesting. So the rule here is to pack light, and to pack waterproof.",
      ],
      sections: [
        {
          heading: "Getting there by open boat",
          body: "Assume the bag will get rained on before it reaches the lodge.",
          products: [
            p("Rain poncho with backpack coverage", "essential", "It covers both the body and the daypack in open boats during a downpour.", "rain poncho with backpack cover reusable"),
            p("Waterproof roll-top duffel (40 L)", "recommended", "Luggage travels in open boats and can get soaked.", "waterproof roll top duffel bag 40L"),
            p("Reusable waterproof storage bags", "recommended", "Extra protection for phones, cash and passports in constant humidity.", "reusable waterproof zip storage bags"),
          ],
        },
        {
          heading: "At the lodge",
          body: "The lodges sit beside protected water, and nothing dries overnight.",
          products: [
            p("Quick-dry socks multipack", "recommended", "Socks rarely dry in Tortuguero's humidity, so bring several pairs.", "quick dry socks multipack hiking"),
            p("Biodegradable soap and shampoo", "recommended", "The lodges sit beside protected canals and wetlands.", "biodegradable soap shampoo travel"),
            p("Packable rain boots", "optional", "The trails are muddy. Many lodges lend boots, so check first.", "packable rain boots foldable"),
            p("Plug-in mosquito repellent", "optional", "Extra protection in the room at night. It uses a US plug and voltage.", "plug in mosquito repellent device"),
          ],
        },
        {
          heading: "The night turtle walk",
          body: "The guides have one request about clothing.",
          products: [
            p("Dark quick-dry long sleeves and pants", "essential", "Guides ask for dark clothing on night turtle tours. Long sleeves and pants also block mosquitoes.", "dark quick dry long sleeve shirt / black lightweight hiking pants"),
          ],
        },
      ],
      skip: ["Rain boots: many lodges lend them. Ask the lodge before buying a pair."],
      luggage: [SMALL_PLANES, LIQUIDS],
      note: "Phones, cameras and flashlights are normally not allowed on the nesting beach during turtle tours, to protect the turtles.",
      pairs: [TROPICAL, BEACH, "into-the-rainforest-jungle-adventures", "wings-wildlife-birdwatching-photography"],
    },
  },
  {
    slug: "caribbean-pura-vida",
    title: "Caribbean Pura Vida: Puerto Viejo & Cahuita",
    layer: "region",
    description: "For humid days and laid-back bike rides along the coast.",
    intro: "Reggae rhythms, chocolate farms, coral reefs and beach towns best explored by bicycle.",
    image_key: null,
    image_alt: null,
    guide: {
      setting: [
        "The Southern Caribbean has its own pace: reggae rhythms, chocolate farms, coral reefs, and beach towns that are best explored by bicycle. Bikes are the main transport here, usually basic beach-cruiser rentals.",
        "The days are humid, with sudden rain. The coastal roads are dark at night. Many small businesses prefer cash, and many places to stay are open-air cabinas and bungalows.",
      ],
      sections: [
        {
          heading: "Riding between beaches",
          body: "Most of the day is spent on a rental bike.",
          products: [
            p("Handlebar phone mount", "recommended", "For finding the way between beaches on a rental bike.", "bike phone mount handlebar waterproof"),
            p("Water-resistant sling bag", "recommended", "Hands-free carrying while you cycle.", "water resistant sling bag crossbody"),
            p("Slim travel wallet", "recommended", "Many small businesses prefer cash. This keeps it organized.", "slim RFID travel wallet minimalist"),
            p("Gel bike seat cover", "optional", "Comfort on basic beach-cruiser rentals.", "gel bike seat cover comfortable"),
            p("Quick-dry sports cap", "optional", "Sun protection that dries after a sudden rain.", "quick dry running cap UPF"),
          ],
        },
        {
          heading: "After sunset",
          body: "The ride home is the part that needs planning.",
          products: [
            p("Clip-on bike lights", "essential", "The coastal roads are dark at night, and bikes are the main transport.", "rechargeable bike light set front rear"),
            p("Reflective slap bands", "recommended", "They make riders and walkers visible after sunset.", "reflective slap bands safety"),
          ],
        },
        {
          heading: "In an open-air cabina",
          body: "One item for travelers staying in the simpler, open places.",
          products: [
            p("Travel mosquito net", "optional", "Useful in open-air cabinas and boutique bungalows.", "travel mosquito net single double"),
          ],
        },
      ],
      skip: [],
      luggage: [SMALL_PLANES],
      note: "",
      pairs: [TROPICAL, BEACH, "under-the-surface-snorkeling", "slow-days-beach-relaxation"],
    },
  },
  {
    slug: "osa-wild",
    title: "Osa Wild: Corcovado & Drake Bay",
    layer: "region",
    description: "For wet boat landings, muddy hikes and lodges with little power.",
    intro: "One of the most biodiverse places on Earth, and one of the most remote.",
    image_key: null,
    image_alt: null,
    guide: {
      setting: [
        "The Osa Peninsula is one of the most biodiverse places on Earth, and one of the most remote. Boat landings are wet, and the guided hikes in Corcovado go through mud and across rivers.",
        "The eco-lodges match the place. Many run on solar power with few outlets, and generators turn off at night. The howler monkeys and the birds start very early.",
      ],
      sections: [
        {
          heading: "Boat landings and Corcovado trails",
          body: "Everything carried on a hike here should be able to get wet.",
          products: [
            p("Waterproof roll-top backpack (25 to 30 L)", "essential", "For wet boat landings and river crossings on Corcovado hikes.", "waterproof roll top backpack 30L"),
            p("Waterproof hard case", "recommended", "Crush-proof and waterproof protection for the phone and documents.", "waterproof hard case dry box small"),
            p("Waterproof gaiters", "recommended", "They keep mud and water out of the shoes on Corcovado trails.", "waterproof hiking gaiters lightweight"),
            p("Biodegradable body wipes", "optional", "For freshening up between long hikes and boat rides.", "biodegradable body wipes large"),
          ],
        },
        {
          heading: "At a lodge with limited power",
          body: "Plan for few outlets, and for dark paths once the generator stops.",
          products: [
            p("Solar power bank", "recommended", "Many lodges run on solar power and have limited outlets.", "solar power bank waterproof 20000mAh"),
            p("Rechargeable LED lantern", "recommended", "Light in the room and on the paths when the generators turn off.", "rechargeable LED camping lantern collapsible"),
            p("Earplugs and eye mask", "optional", "Howler monkeys and dawn birdsong start very early.", "sleep earplugs and eye mask set"),
            p("Compact multi-tool", "optional", "Handy in a remote lodge. It must travel in a checked bag.", "compact multi tool pocket"),
          ],
        },
      ],
      skip: [],
      luggage: [SMALL_PLANES, CARRY_ON_BATTERIES, "A multi-tool goes in checked luggage only."],
      note: "",
      pairs: [TROPICAL, BEACH, "trail-ready-hiking-trekking", "under-the-surface-snorkeling", "wings-wildlife-birdwatching-photography"],
    },
  },
  {
    slug: "san-jose-central-valley-explorer",
    title: "San José & Central Valley Explorer",
    layer: "region",
    description: "Practical gear for city days, cool volcano summits and souvenirs.",
    intro: "City museums, markets, coffee farms and volcano day trips from the capital.",
    image_key: null,
    image_alt: null,
    guide: {
      setting: [
        "San José, the capital, and the Central Valley around it offer museums, markets such as the Mercado Central, coffee farms, and day trips up the Irazú and Poás volcanoes.",
        "It is a different kind of packing: busy streets and buses, uneven sidewalks and cobblestones, cold wind at the volcano summits, and souvenirs to bring home safely.",
      ],
      sections: [
        {
          heading: "A day in the city",
          body: "Markets, buses and crowded streets call for a little care with valuables.",
          products: [
            p("Anti-theft daypack", "essential", "Locking zippers for busy markets, buses and city streets.", "anti theft backpack lockable zipper"),
            p("Hidden money belt", "recommended", "It keeps the passport and cards out of sight in crowded areas.", "hidden money belt RFID"),
            p("Comfortable walking sneakers", "recommended", "For city walking on uneven sidewalks and cobblestones.", "comfortable walking shoes travel breathable"),
            p("Spanish phrasebook", "optional", "Helpful for exploring the city on your own.", "Latin American Spanish phrasebook"),
            p("Portable door stop alarm", "optional", "Extra peace of mind for solo travelers in hotels.", "door stop alarm travel"),
          ],
        },
        {
          heading: "Up at the volcano summits",
          body: "A day trip from the city climbs into a different climate.",
          products: [
            p("Packable windbreaker", "recommended", "The summits of Irazú and Poás are cold and windy.", "packable windbreaker jacket"),
          ],
        },
        {
          heading: "Bringing souvenirs home",
          body: "Coffee, crafts and bottles all need a way into the suitcase.",
          products: [
            p("Bottle protector sleeves", "recommended", "They bring coffee liqueur, rum or hot sauce home safely in checked luggage.", "wine bottle protector sleeve travel reusable"),
            p("Foldable shopping tote", "optional", "For the Mercado Central, coffee shops and craft markets.", "foldable reusable shopping bag"),
          ],
        },
      ],
      skip: [],
      luggage: ["Bottles of liqueur, rum or hot sauce are liquids over 3.4 oz (100 ml), so they go in checked bags."],
      note: "",
      pairs: [TROPICAL, "pura-vida-travel-essentials", "connected-traveler-gadgets"],
    },
  },

  /* ================================================================ activities */
  {
    slug: "trail-ready-hiking-trekking",
    title: "Trail Ready: Hiking & Trekking",
    layer: "activity",
    description: "Grip, hydration and comfort on muddy, humid trails.",
    intro: "From volcano trails to rainforest paths, gear for grip, hydration and comfort on muddy, humid terrain.",
    image_key: null,
    image_alt: null,
    guide: {
      setting: [
        "Hiking in Costa Rica means volcano trails and rainforest paths. The ground is mud, roots and wet volcanic rock. The air is hot and humid, and feet are wet for most of the day.",
        "Three things make the difference on a trail like that: shoes that grip, enough water, and feet that do not blister.",
      ],
      sections: [
        {
          heading: "What you must have",
          body: "Start with the feet.",
          products: [
            p("Waterproof trail shoes", "essential", "Grip on mud, roots and wet volcanic rock.", "waterproof trail running shoes / waterproof hiking shoes"),
            p("Blister patches", "essential", "Wet feet blister quickly on long trails.", "hydrocolloid blister patches"),
          ],
        },
        {
          heading: "What makes the hike better",
          body: "For longer, hotter and steeper days.",
          products: [
            p("Hydration bladder (2 L)", "recommended", "Hands-free drinking on long, hot hikes.", "hydration bladder 2L BPA free"),
            p("Collapsible trekking poles", "recommended", "Stability on steep, slippery descents. They must travel in a checked bag.", "collapsible trekking poles lightweight"),
            p("Emergency whistle", "recommended", "A simple safety item for families and kids on the trail.", "emergency whistle lanyard kids"),
          ],
        },
        {
          heading: "Nice extras",
          body: "Small comforts for people who hike often.",
          products: [
            p("Sweat-wicking headband", "optional", "It keeps sweat out of the eyes in the humidity.", "sweat wicking headband sports"),
            p("Ventilated hiking daypack (25 L)", "optional", "A hip belt and airflow on the back, for longer treks.", "ventilated hiking daypack 25L hip belt"),
            p("Toe-sock liners", "optional", "They reduce friction and blisters.", "toe sock liners hiking"),
          ],
        },
      ],
      skip: [],
      luggage: ["Trekking poles go in checked luggage only."],
      note: "",
      pairs: [TROPICAL, "healthy-traveler-care-kit", "into-the-rainforest-jungle-adventures", "wild-nights-camping"],
    },
  },
  {
    slug: "fly-through-the-canopy-ziplining",
    title: "Fly Through the Canopy: Ziplining",
    layer: "activity",
    description: "What to wear, and how to keep belongings secure on the lines.",
    intro: "Ziplines are one of Costa Rica's top experiences. Operators supply the harness, helmet and gloves.",
    image_key: null,
    image_alt: null,
    guide: {
      setting: [
        "Ziplining is one of Costa Rica's top experiences, and it is part of most adventure and family itineraries. The operator supplies all the safety equipment: harness, helmet and gloves.",
        "So this list is short and practical. It covers what to wear under a harness in heat and humidity, and how to keep a phone, keys, glasses and long hair secure, because loose items are often not allowed on the lines.",
      ],
      sections: [
        {
          heading: "What to wear under the harness",
          body: "A harness can chafe, and operators require closed-toe shoes.",
          products: [
            p("Knee-length athletic shorts", "essential", "They prevent the harness from chafing the inner thigh.", "athletic shorts 9 inch inseam quick dry"),
            p("Compression leggings", "recommended", "A comfortable, chafe-free option under a harness.", "compression leggings women high waist"),
            p("Moisture-wicking athletic tee", "recommended", "It stays comfortable in heat and humidity.", "moisture wicking athletic t shirt"),
            p("Sweat-wicking crew socks", "recommended", "Comfort in closed-toe shoes, which operators require.", "sweat wicking crew socks athletic"),
          ],
        },
        {
          heading: "Keeping things secure on the line",
          body: "Anything that can fall, will. Anything loose near a pulley is a risk.",
          products: [
            p("Zippered running belt", "essential", "It secures the phone and keys. Loose items are often not allowed on the lines.", "running belt zipper phone holder"),
            p("Hair ties and sports headband", "essential", "They keep long hair away from the pulleys and the harness.", "no snag hair ties sports headband"),
            p("Eyeglass retainer strap", "recommended", "It keeps prescription glasses on during the ride.", "eyeglass retainer strap sports"),
            p("Contact lens case and travel solution", "optional", "For glasses wearers who switch to contacts on adventure days.", "contact lens travel kit solution"),
          ],
        },
      ],
      skip: ["Harness, helmet and gloves: the operator supplies them.", "A camera for the ride: most operators sell photo and video packages."],
      luggage: [],
      note: "Most canopy operators sell photo and video packages, and many do not allow personal cameras on the lines.",
      pairs: [TROPICAL, "arenal-volcano-hot-springs", "monteverde-cloud-forest", "rapids-ready-whitewater-rafting"],
    },
  },
  {
    slug: "rapids-ready-whitewater-rafting",
    title: "Rapids Ready: Whitewater Rafting",
    layer: "activity",
    description: "Secure, quick-dry gear for a safe day on the river.",
    intro: "On rivers such as the Pacuare and Sarapiquí, travelers get wet from the first rapid.",
    image_key: null,
    image_alt: null,
    guide: {
      setting: [
        "On rivers such as the Pacuare and the Sarapiquí, you are wet from the first rapid and stay wet for hours. Waves knock things off, and a swim is part of the day.",
        "Everything worn on the raft has to stay on and dry fast. The operator brings the safety gear; the traveler brings the right shoes, the right swimwear and a dry change of clothes.",
      ],
      sections: [
        {
          heading: "What you must have",
          body: "Footwear comes first: flip-flops are not allowed on the river.",
          products: [
            p("Sport sandals with heel strap", "essential", "They stay on the feet in the river. Flip-flops are not allowed.", "sport sandals heel strap water"),
            p("Dry bag (10 L)", "essential", "It keeps a change of clothes dry in the vehicle or the support kayak.", "dry bag 10L roll top"),
            p("Water-resistant zinc sunscreen stick", "essential", "Easy to reapply on the face and ears without wet hands.", "zinc sunscreen stick water resistant SPF 50"),
          ],
        },
        {
          heading: "What to wear on the raft",
          body: "Swimwear that is comfortable soaked, and that stays where it is.",
          products: [
            p("Quick-dry swim shorts with liner", "recommended", "Comfortable when they are soaked for hours.", "quick dry swim trunks liner"),
            p("Secure-fit swim top", "recommended", "It stays in place through rapids and swims.", "sports swim top high neck secure"),
          ],
        },
        {
          heading: "Nice extras",
          body: "For those who want to bring the day home on video. Ask the operator first.",
          products: [
            p("Floating sunglasses", "optional", "They float if a wave knocks them off.", "floating polarized sunglasses"),
            p("Action camera", "optional", "It captures the rapids, where the operator allows it.", "waterproof action camera 4K"),
            p("Floating hand grip", "optional", "It keeps the action camera from sinking.", "floating hand grip action camera"),
          ],
        },
      ],
      skip: ["Helmets, life jackets and paddles: the rafting operator provides them."],
      luggage: [],
      note: "",
      pairs: [TROPICAL, BEACH, "fly-through-the-canopy-ziplining", "trail-ready-hiking-trekking"],
    },
  },
  {
    slug: "pura-vida-surf-kit",
    title: "Pura Vida Surf Kit",
    layer: "activity",
    description: "Gear for long sessions in strong sun. Boards are easy to rent.",
    intro: "From beginner lessons in Tamarindo to point breaks in Pavones, gear for long sessions in strong sun.",
    image_key: null,
    image_alt: null,
    guide: {
      setting: [
        "Costa Rica has surf for everyone, from beginner lessons in Tamarindo to the point breaks of Pavones. A session is long, and all of it is under strong sun.",
        "Boards and leashes are easy to rent locally, so nobody needs to fly with one. What is worth bringing is protection for the skin, ears and feet, and a plan for the rental car and its key.",
      ],
      sections: [
        {
          heading: "In the water",
          body: "Hours on a board mean hours of sun, salt water and rubbing.",
          products: [
            p("Long-sleeve rash guard (UPF 50)", "essential", "It prevents board rash and sunburn.", "long sleeve rash guard UPF 50"),
            p("Surf earplugs", "recommended", "They reduce water in the ears and the risk of surfer's ear.", "surf earplugs reusable"),
            p("Surf hat with chin strap", "optional", "Sun protection that stays on in the water.", "surf hat chin strap UPF"),
            p("Reef booties", "optional", "They protect the feet at rocky and reef breaks.", "reef booties surfing 3mm"),
            p("Board shorts with zip pocket", "optional", "A secure pocket for a key or wax.", "board shorts zipper pocket"),
          ],
        },
        {
          heading: "On the beach and at the car",
          body: "Many surf beaches have no changing rooms, and the car key cannot go in the water.",
          products: [
            p("Hooded changing poncho", "recommended", "For changing discreetly on beaches without facilities.", "surf poncho changing robe hooded"),
            p("Car key lockbox", "recommended", "It secures the rental-car keys while you surf.", "car key lock box combination"),
            p("Soft car roof rack", "optional", "It carries rental boards on any rental car.", "soft roof rack surfboard universal"),
          ],
        },
      ],
      skip: ["Surfboards and leashes: they are easy to rent locally."],
      luggage: [],
      note: "",
      pairs: [BEACH, TROPICAL, "guanacaste-sun-surf-coast", "under-the-surface-snorkeling"],
    },
  },
  {
    slug: "under-the-surface-snorkeling",
    title: "Under the Surface: Snorkeling & Water",
    layer: "activity",
    description: "Comfortable, well-fitting gear that makes every snorkel better.",
    intro: "Caño Island, Cahuita and Catalinas offer clear water and rich marine life.",
    image_key: null,
    image_alt: null,
    guide: {
      setting: [
        "Caño Island, Cahuita and the Catalinas offer clear water and rich marine life, with reefs and turtles. Snorkel tours here are long days in warm water under full sun.",
        "Operators have rental gear, but it is shared. What a traveler gains by bringing their own is fit and hygiene: a mask that suits their own face, and stays clear in the warm, humid air.",
      ],
      sections: [
        {
          heading: "Seeing clearly",
          body: "A mask that fits and stays clear is most of a good snorkel.",
          products: [
            p("Anti-fog spray", "essential", "Clear vision in warm, humid conditions.", "snorkel mask anti fog spray"),
            p("Mask and snorkel set", "recommended", "A better fit, and more hygienic, than shared rental gear.", "snorkel set dry top adult"),
            p("Kids' snorkel set", "optional", "A proper fit for children's faces.", "kids snorkel mask set"),
          ],
        },
        {
          heading: "In the water for hours",
          body: "Sun on the back, and the occasional jellyfish.",
          products: [
            p("Lycra dive skin", "recommended", "Full-body protection from the sun and from jellyfish.", "full body dive skin lycra"),
            p("Underwater phone case", "optional", "For photos of reefs and turtles.", "underwater phone case snorkeling"),
            p("Travel fins", "optional", "Short fins pack easily. Operators usually provide fins, so these are only for those who prefer their own.", "short travel snorkel fins"),
          ],
        },
        {
          heading: "Back on the boat",
          body: "Looking after ears and wet gear at the end of the day.",
          products: [
            p("Ear-drying drops", "optional", "They help prevent swimmer's ear after long days in the water.", "swimmers ear drying drops"),
            p("Mesh gear bag", "optional", "It lets wet gear drain and dry.", "mesh snorkel gear bag"),
          ],
        },
      ],
      skip: ["Fins: operators usually provide them.", "Life jackets and snorkel vests: the operator provides them."],
      luggage: [LIQUIDS],
      note: "",
      pairs: [BEACH, TROPICAL, "osa-wild", "caribbean-pura-vida", "pura-vida-surf-kit"],
    },
  },
  {
    slug: "wings-wildlife-birdwatching-photography",
    title: "Wings & Wildlife: Birdwatching & Photography",
    layer: "activity",
    description: "For travelers who come to look closely and capture the moment.",
    intro: "With more than 900 bird species, quetzals, toucans, sloths and monkeys, Costa Rica rewards travelers who come ready to look closely.",
    image_key: "/photos/poas-tucan-pico-iris.jpg",
    image_alt: "A keel-billed toucan perched on a branch",
    guide: {
      setting: [
        "Costa Rica has more than 900 bird species, along with quetzals, toucans, sloths and monkeys. It rewards the traveler who comes ready to look closely and to capture the moment.",
        "The wildlife lives in rainforest shade and mist, so the light is low. Showers arrive without warning, lodges are humid overnight, and the days of shooting are long with few outlets. Humidity is the main enemy of a camera here.",
      ],
      sections: [
        {
          heading: "Seeing the wildlife",
          body: "Most sightings are far away, high up, and in shade.",
          products: [
            p("Waterproof binoculars 8x42", "essential", "A bright, fog-proof view in rainforest shade and mist.", "waterproof binoculars 8x42 fogproof"),
            p("The Birds of Costa Rica field guide", "recommended", "For identifying species before and after guided walks.", "Birds of Costa Rica field guide Garrigues"),
            p("Smartphone digiscoping adapter", "recommended", "It takes photos through the guide's spotting scope.", "phone adapter binoculars spotting scope"),
            p("Binocular harness strap", "optional", "It takes the weight off the neck on long walks.", "binocular harness strap"),
          ],
        },
        {
          heading: "Shooting all day",
          body: "For travelers carrying a camera, power and storage run out first.",
          products: [
            p("Spare camera batteries and dual charger", "recommended", "Shooting days are long and outlets are limited. The batteries travel in the carry-on only.", "camera battery dual charger kit"),
            p("High-capacity SD cards", "recommended", "Burst shooting fills cards quickly.", "SD card 128GB V30"),
            p("Compact travel monopod", "optional", "It steadies long lenses for low-light rainforest shots.", "travel monopod lightweight camera"),
          ],
        },
        {
          heading: "Protecting the camera from rain and humidity",
          body: "Humidity protection is what matters most for a camera here.",
          products: [
            p("Camera rain cover", "recommended", "It protects the camera and lens in sudden showers.", "camera rain cover telephoto lens"),
            p("Lens cleaning kit", "recommended", "It removes mist, dust and fingerprints.", "lens cleaning kit camera microfiber"),
            p("Camera dry box", "optional", "It protects gear from the humidity in lodges overnight.", "camera dry box humidity control"),
          ],
        },
      ],
      skip: [],
      luggage: [CARRY_ON_BATTERIES],
      note: "Drones are not part of this list. Flying one in a national park is prohibited, and any other use requires registration with Costa Rica's civil aviation authority.",
      pairs: [TROPICAL, "into-the-rainforest-jungle-adventures", "tortuguero-canals-turtles", "osa-wild", "connected-traveler-gadgets"],
    },
  },
  {
    slug: "into-the-rainforest-jungle-adventures",
    title: "Into the Rainforest: Jungle Adventures",
    layer: "activity",
    description: "For seeing in the dark, avoiding bites and exploring safely.",
    intro: "Night walks, rainforest trails and wildlife encounters.",
    image_key: null,
    image_alt: null,
    guide: {
      setting: [
        "Night walks and rainforest hikes are offered in many regions of Costa Rica, and they are where travelers meet the wildlife up close. Much of that happens in the dark, with a guide.",
        "The rainforest asks for two things: a way to see without disturbing the animals, and protection from what bites, mainly mosquitoes at dusk in the lowland forests, and ticks on the trails.",
      ],
      sections: [
        {
          heading: "On a night walk",
          body: "The forest is at its busiest after dark.",
          products: [
            p("Headlamp with red light", "essential", "Hands-free light for night tours. The red light disturbs wildlife less.", "rechargeable headlamp red light"),
            p("UV flashlight", "optional", "Night tours reveal scorpions and insects that glow under it.", "UV flashlight 365nm"),
          ],
        },
        {
          heading: "Keeping the bites away",
          body: "Prepare the clothes at home, and check after every hike.",
          products: [
            p("Permethrin clothing spray", "recommended", "It treats clothes so they repel mosquitoes and ticks for weeks.", "permethrin spray for clothing"),
            p("Tick remover tool", "recommended", "Safe, simple removal of ticks after a hike.", "tick remover tool"),
            p("Mosquito head net", "optional", "Extra protection at dusk in lowland forests.", "mosquito head net fine mesh"),
          ],
        },
        {
          heading: "On the trail by day",
          body: "For open stretches of trail, and for young explorers.",
          products: [
            p("Quick-dry boonie hat with neck flap", "recommended", "Rain and sun protection on open trails.", "boonie hat neck flap quick dry"),
            p("Kids' explorer kit", "optional", "A magnifier and compass that keep children engaged.", "kids explorer kit binoculars magnifying glass"),
            p("Waterproof field notebook", "optional", "Notes and sketches that survive the rain.", "waterproof notebook all weather"),
          ],
        },
      ],
      skip: [],
      luggage: [LIQUIDS],
      note: "",
      pairs: [TROPICAL, "healthy-traveler-care-kit", "trail-ready-hiking-trekking", "wings-wildlife-birdwatching-photography"],
    },
  },
  {
    slug: "slow-days-beach-relaxation",
    title: "Slow Days: Beach & Relaxation",
    layer: "activity",
    description: "Small comforts that turn a beach day into true rest.",
    intro: "For couples, honeymooners and wellness travelers: small comforts that turn a beach day or villa afternoon into true rest.",
    image_key: null,
    image_alt: null,
    guide: {
      setting: [
        "Not every day in Costa Rica is an adventure. For couples, honeymooners and wellness travelers, some of the best days are spent at the pool, on the beach or on a villa terrace, doing very little.",
        "Nothing here is essential. These are small comforts, chosen for heat, sand, splashes and salt, that turn a slow afternoon into true rest.",
      ],
      sections: [
        {
          heading: "By the pool or on the sand",
          body: "Something to read, something cold to drink, and shade for the little ones.",
          products: [
            p("Waterproof e-reader", "recommended", "For reading at the pool or beach without worrying about splashes.", "waterproof e-reader"),
            p("Insulated tumbler with lid", "recommended", "It keeps drinks cold in the heat and keeps the sand out.", "insulated tumbler with lid 20 oz"),
            p("Pop-up beach sun shelter", "optional", "Shade for families with small children.", "pop up beach tent sun shelter UPF"),
            p("Hair UV protection spray", "optional", "It protects hair from sun, salt and chlorine.", "hair UV protection spray"),
          ],
        },
        {
          heading: "A quiet afternoon at the villa",
          body: "For the balcony, and for the afternoons when it rains.",
          products: [
            p("Compact waterproof speaker", "optional", "Quiet music on a balcony or beach. Keep the volume low near wildlife.", "waterproof bluetooth speaker small"),
            p("Waterproof playing cards", "optional", "Entertainment for the beach and for rainy afternoons.", "waterproof playing cards plastic"),
          ],
        },
        {
          heading: "For a wellness stay",
          body: "For retreats and spa-focused trips.",
          products: [
            p("Foldable travel yoga mat", "optional", "For sunrise yoga at wellness retreats and villas.", "foldable travel yoga mat"),
            p("Aromatherapy roll-on set", "optional", "Relaxation and travel wellness for spa-focused trips.", "essential oil roll on set travel"),
          ],
        },
      ],
      skip: ["Hammocks and beach towels are cheaper and easier to buy locally."],
      luggage: [LIQUIDS],
      note: "",
      pairs: [BEACH, "guanacaste-sun-surf-coast", "arenal-volcano-hot-springs", "healthy-traveler-care-kit"],
    },
  },
  {
    slug: "wild-nights-camping",
    title: "Wild Nights: Camping & Outdoor Adventures",
    layer: "activity",
    description: "For nights in the mountains, from Chirripó to ranger stations.",
    intro: "From the cold summit of Cerro Chirripó (3,820 m) to rainforest ranger stations, gear for nights in the mountains and the wild.",
    image_key: null,
    image_alt: null,
    guide: {
      setting: [
        "Costa Rica has cold nights too. On Cerro Chirripó, at 3,820 m, the hike to the summit starts before dawn in near-freezing temperatures. Lower down, rainforest ranger stations offer nights deep in the wild.",
        "The nights are spent in mountain huts, lodges and tents. This list is about staying warm, sleeping well and having safe water to drink on a long trail.",
      ],
      sections: [
        {
          heading: "The cold summit morning",
          body: "The hardest hour is the one before sunrise at the top.",
          products: [
            p("Synthetic insulated jacket", "essential", "Temperatures are near freezing at Chirripó's summit before dawn.", "synthetic insulated jacket packable"),
            p("Thermal base-layer leggings", "recommended", "Warmth for cold mountain nights.", "thermal base layer leggings"),
            p("Insulated gloves", "recommended", "For cold hands on the summit hike.", "insulated winter gloves lightweight"),
            p("Air-activated hand warmers", "optional", "Extra warmth for the summit sunrise.", "hand warmers air activated"),
          ],
        },
        {
          heading: "A night in a hut or tent",
          body: "Sleeping well is half of the next day's hike.",
          products: [
            p("Sleeping bag liner", "recommended", "It adds warmth and hygiene in mountain huts and lodges.", "sleeping bag liner travel"),
            p("Inflatable travel pillow", "optional", "Better sleep in huts and tents.", "inflatable camping pillow ultralight"),
          ],
        },
        {
          heading: "On the trail",
          body: "Water, and order inside the pack.",
          products: [
            p("Water filter bottle", "recommended", "Safe drinking water on long trails.", "water filter bottle travel"),
            p("Ultralight stuff sacks", "optional", "They organize and protect gear inside a backpack.", "ultralight stuff sacks set"),
          ],
        },
      ],
      skip: ["Camping stove fuel: it cannot travel on flights. Buy it locally, or rely on lodge meals."],
      luggage: [],
      note: "Camping stove fuel cannot travel on flights. Buy it locally or rely on lodge meals.",
      pairs: ["trail-ready-hiking-trekking", TROPICAL, "monteverde-cloud-forest", "healthy-traveler-care-kit"],
    },
  },
];
