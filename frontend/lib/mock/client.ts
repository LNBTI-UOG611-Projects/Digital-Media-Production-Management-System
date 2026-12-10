// Sample data for the client portal preview. Replace each export with an API call when the
// client endpoints are ready. Field names follow the Django models (projects, sales, finance, deliverables).

export const PROJECT_STAGES = [
  "confirmed",
  "pre_production",
  "production",
  "post_production",
  "review",
  "delivered",
  "paid",
] as const;
export type Stage = (typeof PROJECT_STAGES)[number];

export type Deliverable = {
  id: number;
  name: string;
  type: "video" | "audio" | "image" | "script";
  version_no: number;
  status: "pending" | "review" | "approved" | "changes requested";
  proof_link: string;
  final_link: string | null;
  revisions_used: number;
};

export type VoiceOption = { id: number; name: string; style: string; sample: string };

export type CrewMember = { id: number; name: string; role: string; rating: number | null };

export type Project = {
  id: number;
  title: string;
  package: string;
  stage: Stage;
  start_date: string;
  end_date: string;
  manager: string;
  revision_limit: number;
  deliverables: Deliverable[];
  script: { status: "pending" | "approved" | "changes requested"; link: string; voices: VoiceOption[]; chosen_voice: number | null } | null;
  crew: CrewMember[];
  updates: { when: string; text: string }[];
};

export const projects: Project[] = [
  {
    id: 101,
    title: "Ceylon Tea Co. – Spring TV Commercial",
    package: "Professional",
    stage: "review",
    start_date: "2026-11-02",
    end_date: "2026-12-20",
    manager: "Dilani Perera",
    revision_limit: 3,
    deliverables: [
      { id: 1, name: "30s TV spot", type: "video", version_no: 2, status: "review", proof_link: "https://example.com/proof/tv-30s-v2", final_link: null, revisions_used: 1 },
      { id: 2, name: "15s social cut-down", type: "video", version_no: 1, status: "review", proof_link: "https://example.com/proof/social-15s-v1", final_link: null, revisions_used: 0 },
      { id: 3, name: "Radio version", type: "audio", version_no: 3, status: "approved", proof_link: "https://example.com/proof/radio-v3", final_link: "https://example.com/final/radio", revisions_used: 2 },
    ],
    script: {
      status: "approved",
      link: "https://example.com/scripts/ceylon-tea-v4",
      voices: [
        { id: 1, name: "Ruwan S.", style: "Warm, mature male (English)", sample: "https://example.com/voices/ruwan" },
        { id: 2, name: "Nadeesha K.", style: "Bright, friendly female (English, Sinhala)", sample: "https://example.com/voices/nadeesha" },
      ],
      chosen_voice: 2,
    },
    crew: [
      { id: 11, name: "Kasun Fernando", role: "Director", rating: null },
      { id: 12, name: "Ishara Silva", role: "Camera operator", rating: null },
      { id: 13, name: "Nadeesha K.", role: "Voice artist", rating: 5 },
      { id: 14, name: "Tharindu Jay", role: "Editor", rating: null },
    ],
    updates: [
      { when: "2026-12-08", text: "Version 2 of the 30s TV spot is ready for your review." },
      { when: "2026-12-04", text: "Radio version approved and final file delivered." },
      { when: "2026-11-21", text: "Shoot completed at Nuwara Eliya estate." },
      { when: "2026-11-10", text: "Script v4 approved. Nadeesha K. cast as voice." },
    ],
  },
  {
    id: 102,
    title: "Year-end Radio Campaign",
    package: "Essential",
    stage: "pre_production",
    start_date: "2026-12-01",
    end_date: "2027-01-10",
    manager: "Dilani Perera",
    revision_limit: 2,
    deliverables: [],
    script: {
      status: "pending",
      link: "https://example.com/scripts/yearend-v1",
      voices: [
        { id: 3, name: "Ruwan S.", style: "Warm, mature male (English)", sample: "https://example.com/voices/ruwan" },
        { id: 4, name: "Amaya D.", style: "Energetic female (Sinhala, Tamil)", sample: "https://example.com/voices/amaya" },
        { id: 5, name: "Shehan P.", style: "Young, upbeat male (Sinhala)", sample: "https://example.com/voices/shehan" },
      ],
      chosen_voice: null,
    },
    crew: [{ id: 21, name: "Amaya D.", role: "Voice artist", rating: null }],
    updates: [{ when: "2026-12-06", text: "First script draft and three voice options are ready for you." }],
  },
  {
    id: 99,
    title: "Product Photoshoot – Gift Range",
    package: "Essential",
    stage: "paid",
    start_date: "2026-09-01",
    end_date: "2026-09-20",
    manager: "Ravi Gunasekara",
    revision_limit: 2,
    deliverables: [
      { id: 7, name: "Edited photo set (40)", type: "image", version_no: 2, status: "approved", proof_link: "https://example.com/proof/photos-v2", final_link: "https://example.com/final/photos", revisions_used: 1 },
    ],
    script: null,
    crew: [
      { id: 31, name: "Ishara Silva", role: "Photographer", rating: 4 },
      { id: 32, name: "Malsha R.", role: "Stylist", rating: 5 },
    ],
    updates: [{ when: "2026-09-20", text: "Final photos delivered. Thank you!" }],
  },
];

export type QuoteLine = { description: string; qty: number; unit_price: number };
export type Quotation = {
  id: number;
  number: string;
  title: string;
  version: number;
  status: "sent" | "accepted" | "rejected" | "expired";
  issued: string;
  expiry: string;
  lines: QuoteLine[];
  discount: number;
  notes: string;
};

export const quotations: Quotation[] = [
  {
    id: 1,
    number: "Q-2026-0142",
    title: "Corporate Event Highlight Video",
    version: 2,
    status: "sent",
    issued: "2026-12-05",
    expiry: "2026-12-19",
    lines: [
      { description: "Professional package (base)", qty: 1, unit_price: 180000 },
      { description: "Drone footage", qty: 1, unit_price: 40000 },
      { description: "Extra camera operator (per day)", qty: 2, unit_price: 25000 },
    ],
    discount: 10000,
    notes: "Version 2 adds the second shooting day you asked for.",
  },
  {
    id: 2,
    number: "Q-2026-0118",
    title: "Ceylon Tea Co. – Spring TV Commercial",
    version: 1,
    status: "accepted",
    issued: "2026-10-20",
    expiry: "2026-11-03",
    lines: [
      { description: "Professional package (base)", qty: 1, unit_price: 180000 },
      { description: "Voice talent", qty: 1, unit_price: 30000 },
      { description: "Social media cut-down", qty: 1, unit_price: 20000 },
    ],
    discount: 0,
    notes: "",
  },
];

export type Invoice = {
  id: number;
  number: string;
  project: string;
  issued: string;
  due: string;
  amount: number;
  paid: number;
  status: "sent" | "paid" | "overdue";
};

export const invoices: Invoice[] = [
  { id: 1, number: "INV-2026-0311", project: "Ceylon Tea Co. – Spring TV Commercial", issued: "2026-11-03", due: "2026-11-17", amount: 115000, paid: 115000, status: "paid" },
  { id: 2, number: "INV-2026-0388", project: "Ceylon Tea Co. – Spring TV Commercial", issued: "2026-12-08", due: "2026-12-22", amount: 115000, paid: 0, status: "sent" },
  { id: 3, number: "INV-2026-0354", project: "Year-end Radio Campaign", issued: "2026-11-25", due: "2026-12-05", amount: 45000, paid: 0, status: "overdue" },
  { id: 4, number: "INV-2026-0207", project: "Product Photoshoot – Gift Range", issued: "2026-09-21", due: "2026-10-05", amount: 60000, paid: 60000, status: "paid" },
];

export const packages = [
  { id: 1, name: "Essential", base_price: 50000, revision_limit: 2 },
  { id: 2, name: "Professional", base_price: 180000, revision_limit: 3 },
  { id: 3, name: "Premium", base_price: 500000, revision_limit: 5 },
];

export const addons = [
  { id: 1, name: "Drone footage", price: 40000 },
  { id: 2, name: "Voice talent", price: 30000 },
  { id: 3, name: "Extra shooting day", price: 60000 },
  { id: 4, name: "Subtitles (2 languages)", price: 15000 },
];

export const services = ["TV commercial", "Radio advert", "Corporate video", "Event coverage", "Photography", "Voice-over", "Social media content"];

export const clientNotifications = [
  { id: 1, text: "Version 2 of “30s TV spot” is ready to review.", when: "2 days ago" },
  { id: 2, text: "Quotation Q-2026-0142 (v2) has been sent to you.", when: "5 days ago" },
  { id: 3, text: "Invoice INV-2026-0354 is overdue.", when: "5 days ago" },
];

/** Canned chatbot answers, until the chatbot API is ready. */
export const chatbotFaq: { keywords: string[]; answer: string }[] = [
  { keywords: ["price", "cost", "package", "how much"], answer: "Our packages start from LKR 50,000 (Essential), LKR 180,000 (Professional) and LKR 500,000 (Premium). You can request an exact quotation from “New request”." },
  { keywords: ["revision", "change", "edit"], answer: "Each package includes a set number of revision rounds: Essential 2, Professional 3, Premium 5. You can see how many you have used on each deliverable." },
  { keywords: ["pay", "invoice", "bank", "card"], answer: "You can pay invoices online from the Invoices page, by card or bank transfer. Receipts are emailed to you automatically." },
  { keywords: ["time", "long", "deadline", "turnaround"], answer: "A typical radio advert takes 1–2 weeks and a TV commercial 4–6 weeks, depending on the shoot. Your project page shows the current stage." },
  { keywords: ["voice", "cast", "artist"], answer: "We offer Sinhala, Tamil and English voice artists. When your script is ready you can listen to samples and choose a voice on your project page." },
];
