/* ==========================================================
   LITTLE CHEF WEBSITE SETTINGS — the only file you need to edit
   ========================================================== */
window.LC_CONFIG = {
  // Google Apps Script web app URL (see README.md, "Visit Planner setup").
  // While empty, booking requests are sent by WhatsApp instead.
  API_URL: "https://script.google.com/macros/s/AKfycbx2DuARfFV6yn7n7YBom2o-TORU86NxvDuPgXSXkekTL1PCDxZPMHHgwSPK5nHsnXeI4Q/exec",

  // WhatsApp / phone
  WHATSAPP: "919133308091",
  PHONE_DISPLAY: "+91 91333 08091",
  EMAIL: "help@littlechefs.in",

  // Social links
  INSTAGRAM_URL: "https://www.instagram.com/littlechefbypistahouse/",
  INSTAGRAM_HANDLE: "littlechefbypistahouse",
  YOUTUBE_URL: "",            // e.g. "https://www.youtube.com/@littlechefbypistahouse" — hidden while empty

  // Live Instagram feed on the website (see README.md, "Instagram feed").
  // Paste your Behold JSON feed URL here, e.g. "https://feeds.behold.so/AbC123xyz"
  INSTAGRAM_FEED_URL: "",

  SITE_URL: "https://www.littlechefs.in",
  FACTORY_ADDRESS: "Pista House Factory, Shamshabad, Sayyed Guda, Hyderabad, Telangana 501218",
  // Google Maps link to the factory, used on the website and in invitation / reminder messages.
  // Tip: open the factory in Google Maps > Share > Copy link, and paste it here (and in apps-script/Code.gs).
  MAPS_URL: "https://www.google.com/maps/search/?api=1&query=Pista+House+Factory+Shamshabad+Hyderabad",

  // Invitation message to schools (keep these the same as in apps-script/Code.gs)
  PROGRAM_NAME: "Little Chef Factory Experience by Pista House",
  INCLUDED: [
    "Guided factory tour with the Little Chef team",
    "Official Little Chef certificate for every student",
    "Little Chef Factory Passport",
    "Special Pista House cookie box",
    "Group photo memory",
    "Refreshments and a complimentary meal"
  ]
};
