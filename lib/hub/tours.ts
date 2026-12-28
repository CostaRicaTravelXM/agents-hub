/**
 * The short tours people see the first time they open a section.
 *
 * TO CHANGE THE WORDS, edit the text between the quotes and save. That is all.
 *
 *  - `title`: the name at the top of the card.
 *  - `steps`: three to five, in order, one short sentence each. `at` is the part
 *    of the screen the step points at; leave it as it is. A step whose part is
 *    not on the screen (an empty list, a role that may not do it) is left out.
 *
 * TO TELL PEOPLE ABOUT SOMETHING NEW in a section, write `news` (one step, like
 * the others) and add 1 to `version`. Everyone who already finished or skipped
 * that tour sees the note once. People who never took the tour just get the
 * tour. Next time, replace the note and add 1 again.
 *
 * TO POINT AT ANOTHER PART of a screen, put data-tour="some-name" on it and use
 * that name in `at`. "hub." tours are for advisors and "admin." for the team.
 */
export type TourStep = { at: string; text: string };
export type Tour = { title: string; version: number; steps: TourStep[]; news?: TourStep };

export const TOURS = {
  // ------------------------------------------------------------ Advisors
  "hub.home": {
    title: "Home",
    version: 1,
    steps: [
      { at: "home-quote", text: "When a client wants a trip, press this button and tell us about it." },
      { at: "home-learning", text: "Your masterclass waits here, so you can start it or go on with it." },
      { at: "home-modules", text: "Each box opens one part of the Hub." },
      { at: "main-menu", text: "This menu takes you to every part of the Hub, from any page." },
      { at: "bell", text: "The bell tells you when our team has answered you." },
    ],
  },
  "hub.learning": {
    title: "Learning",
    version: 1,
    steps: [
      { at: "learning-tabs", text: "Your masterclasses, your progress and your certificates are behind these buttons." },
      { at: "learning-search", text: "Looking for one topic? Type a word here." },
      { at: "course", text: "Press a masterclass to open it; the Hub remembers where you stop." },
    ],
  },
  "hub.fam-trips": {
    title: "FAM Trips",
    version: 1,
    steps: [
      { at: "page-title", text: "These are the trips where you come and see Costa Rica with us." },
      { at: "card", text: "Each card is one trip: press it to read the plan and ask for a place." },
      { at: "page-actions", text: "Is the trip for a client and not for you? Ask for a quote here." },
    ],
  },
  "hub.offers": {
    title: "Current Offers",
    version: 1,
    steps: [
      { at: "page-title", text: "Everything here can be sold to your clients today." },
      { at: "card", text: "Press an offer to read what it includes and until when it lasts." },
      { at: "page-actions", text: "When a client is interested, ask us for a quote here." },
    ],
  },
  "hub.quotes": {
    title: "Quotes",
    version: 1,
    steps: [
      { at: "quote-new", text: "Press here to ask us for a quote; it takes about two minutes." },
      { at: "quote-views", text: "Switch here between requests in progress and finished ones." },
      { at: "quote-list", text: "Each line is one request, and the label says where it is." },
      { at: "quote-policy", text: "Our cancellation policy is always here, ready for your client." },
    ],
  },
  "hub.quote-new": {
    title: "Request a quote",
    version: 1,
    steps: [
      { at: "quote-travelers", text: "Only the number of adults is needed; leave empty what you do not know." },
      { at: "quote-interests", text: "Tell us in your own words what your client would enjoy." },
      { at: "quote-more", text: "Open this part if you know more; it helps us answer faster." },
      { at: "quote-submit", text: "Press here to send it, and we answer you here and by email." },
    ],
  },
  "hub.quote": {
    title: "Your request",
    version: 1,
    steps: [
      { at: "quote-steps", text: "This shows where your request is and whose turn it is." },
      { at: "quote-answer", text: "Your quote appears here, ready to accept or to ask for changes." },
      { at: "quote-conversation", text: "Write to our team here whenever you have a question." },
      { at: "quote-copy", text: "Add a colleague here if they should get the same emails." },
    ],
  },
  "hub.books": {
    title: "Books",
    version: 1,
    steps: [
      { at: "page-title", text: "These are our guides to Costa Rica, to read on any screen." },
      { at: "card", text: "Press a cover to open the book." },
      { at: "card-action", text: "The Hub remembers your page, and this button takes you back to it." },
    ],
  },
  "hub.marketing": {
    title: "Marketing Assets",
    version: 1,
    steps: [
      { at: "page-title", text: "Photos, videos and logos you may use with your clients." },
      { at: "marketing-search", text: "Type a word here to find a folder or a file." },
      { at: "marketing-folders", text: "Press a folder to see what is inside." },
      { at: "marketing-files", text: "Press a file to see it large and to download it." },
    ],
  },
  "hub.travel-essentials": {
    title: "Travel Essentials",
    version: 1,
    steps: [
      { at: "essentials-you", text: "Coming on a FAM trip? Start here to pack for yourself." },
      { at: "essentials-clients", text: "Start here to send a packing list to a client." },
      { at: "essentials-kinds", text: "Choose a general list, or one for a region or an activity." },
      { at: "card", text: "Press a list to read it and share it." },
    ],
  },
  "hub.tools": {
    title: "Tools",
    version: 1,
    steps: [
      { at: "page-title", text: "Small helpers for your work with clients live here." },
      { at: "tool", text: "Press a tool to open it." },
      { at: "tool-about", text: "This line tells you what each tool does before you open it." },
    ],
  },
  "hub.faqs": {
    title: "FAQs",
    version: 1,
    steps: [
      { at: "faq-search", text: "Type one word, such as “rain”, to find an answer." },
      { at: "faq-categories", text: "Or press a topic to see only its questions." },
      { at: "faq-question", text: "Press a question to read the answer and copy it for your client." },
    ],
  },
  "hub.profile": {
    title: "Profile",
    version: 1,
    steps: [
      { at: "profile-details", text: "Write your name as you want it on your certificates." },
      { at: "profile-emails", text: "Choose here if you want our news by email." },
      { at: "profile-password", text: "Press here when you want a new password." },
      { at: "profile-tours", text: "Press here whenever you want to see these short tours again." },
    ],
  },

  // ------------------------------------------------------------ The team
  "admin.my-day": {
    title: "My day",
    // Version 2: the Simple and Advanced menu.
    version: 2,
    steps: [
      { at: "my-day-list", text: "Start here: these advisors are waiting for our first answer." },
      { at: "quotes-scope", text: "See your own requests, or everyone’s." },
      { at: "admin-search", text: "Type a name, an agency or a Booking number to go straight to it." },
      { at: "admin-menu", text: "The rest of Admin is in this menu; press Advanced in it to see every part." },
    ],
    news: { at: "admin-menu", text: "This menu is shorter now: press Advanced in it to see every part of Admin." },
  },
  "admin.quote": {
    title: "Quote request",
    // Version 2 added the note below.
    version: 2,
    steps: [
      { at: "quote-stages", text: "This line shows where the trip is; press a step to move it there." },
      { at: "quote-main", text: "This button is always the next thing to do." },
      { at: "quote-hold", text: "What you send waits here a few minutes, so you can still undo it." },
      { at: "quote-side", text: "The owner, private notes and trip details open from these lines." },
      { at: "quote-more-menu", text: "Close the request or change its date from here." },
    ],
    news: { at: "quote-main", text: "After you send something, you now have a few minutes to undo it." },
  },
  "admin.quotes": {
    title: "Quotes",
    version: 1,
    steps: [
      { at: "quotes-view", text: "See the requests as a board or as a list." },
      { at: "quotes-scope", text: "See your own requests, or everyone’s." },
      { at: "quotes-board", text: "Each column is a stage; drag a card, or press Move, to change it." },
      { at: "search", text: "Find a request by trip, advisor, agency or Booking number." },
      { at: "page-actions", text: "Did an advisor write by email? Enter their request here." },
    ],
  },
  "admin.saved-replies": {
    title: "Saved replies",
    version: 1,
    steps: [
      { at: "page-title", text: "Keep here the answers the team writes again and again." },
      { at: "add", text: "Press here to write a new one." },
      { at: "list", text: "Change or reorder them here; the whole team sees the same list." },
    ],
  },
  "admin.quote-settings": {
    title: "Quote settings",
    version: 1,
    steps: [
      { at: "settings-undo", text: "Choose how many minutes the team has to undo what it sends." },
      { at: "settings-email", text: "Turn the morning email on or off and choose its time." },
      { at: "settings-next", text: "This line says when the next one goes out." },
    ],
  },
  "admin.overview": {
    title: "Learning overview",
    version: 1,
    steps: [
      { at: "overview-range", text: "Choose the dates first; the numbers follow them." },
      { at: "overview-numbers", text: "These are the main numbers, for advisors only." },
      { at: "list", text: "Press a course to see where people stop." },
      { at: "page-actions", text: "See how new advisors get started, or download the list of agents." },
    ],
  },
  "admin.reports": {
    title: "Reports",
    version: 1,
    steps: [
      { at: "page-title", text: "These emails go out on their own, on the days you choose." },
      { at: "page-actions", text: "Press here to make a new report." },
      { at: "list", text: "Press a report to change it or to send it now." },
    ],
  },
  "admin.courses": {
    title: "Courses",
    version: 1,
    steps: [
      { at: "page-title", text: "The masterclasses advisors see in Learning are made here." },
      { at: "page-actions", text: "Press here to start a new course." },
      { at: "list", text: "Press a course to change its lessons, its quiz or who can see it." },
    ],
  },
  "admin.categories": {
    title: "Categories",
    version: 1,
    steps: [
      { at: "page-title", text: "Categories are the topics advisors filter the courses by." },
      { at: "add", text: "Press here to add one." },
      { at: "list", text: "Change the name of a category here, or remove it." },
    ],
  },
  "admin.agents": {
    title: "Agents",
    version: 1,
    steps: [
      { at: "search", text: "Find an advisor by name, email, agency or country." },
      { at: "agent-filters", text: "These buttons show only the advisors you are looking for." },
      { at: "list", text: "Press a name to see their details and their courses." },
      { at: "page-actions", text: "Invite an advisor or download the list from here." },
    ],
  },
  "admin.groups": {
    title: "Groups",
    version: 1,
    steps: [
      { at: "page-title", text: "A group gives some advisors courses the others do not see." },
      { at: "page-actions", text: "Press here to make a new group." },
      { at: "list", text: "Press a group to add people or to share its invite link." },
    ],
  },
  "admin.team": {
    title: "Team",
    version: 1,
    steps: [
      { at: "page-title", text: "These are the people who can open Admin." },
      { at: "page-actions", text: "Press here to add someone from the team." },
      { at: "list", text: "Change here what each person may do." },
    ],
  },
  "admin.roles": {
    title: "Roles",
    version: 1,
    steps: [
      { at: "page-title", text: "A role decides which parts of Admin a person can open and change." },
      { at: "page-actions", text: "Press here to make a new role." },
      { at: "list", text: "Press a role to see or change what it allows." },
    ],
  },
  "admin.notifications": {
    title: "Notifications",
    version: 1,
    steps: [
      { at: "notification-new", text: "Write one message here for every advisor or for one group." },
      { at: "notification-review", text: "You see it once more before anything is sent." },
      { at: "notification-sent", text: "What was already sent is listed here, and you can send it again." },
    ],
  },
  "admin.home": {
    title: "Home",
    version: 1,
    steps: [
      { at: "home-top-banner", text: "Add the pictures advisors see at the top of Home." },
      { at: "home-sections", text: "Choose which parts of Home show, and in what order." },
      { at: "page-actions", text: "Look at Home the way an advisor sees it." },
    ],
  },
  "admin.fam-trips": {
    title: "FAM Trips",
    version: 1,
    steps: [
      { at: "page-title", text: "Advisors find these trips under FAM Trips." },
      { at: "page-actions", text: "Press here to add a trip." },
      { at: "list", text: "Press a trip to change it, or drag it to change the order." },
    ],
  },
  "admin.offers": {
    title: "Offers",
    version: 1,
    steps: [
      { at: "page-title", text: "An offer shows by itself from its first day to its last." },
      { at: "page-actions", text: "Press here to add an offer." },
      { at: "list", text: "Press an offer to change it, or drag it to change the order." },
    ],
  },
  "admin.books": {
    title: "Books",
    version: 1,
    steps: [
      { at: "page-title", text: "Advisors read these guides page by page, inside the Hub." },
      { at: "page-actions", text: "Press here to add a book from a PDF." },
      { at: "list", text: "Press a book to change it, or drag it to change the order." },
    ],
  },
  "admin.links": {
    title: "Links",
    version: 1,
    steps: [
      { at: "page-title", text: "These folders and pages show under Marketing Assets." },
      { at: "add", text: "Press here to add a link." },
      { at: "list", text: "Change a link here, or remove it." },
    ],
  },
  "admin.travel-essentials": {
    title: "Travel Essentials",
    version: 1,
    steps: [
      { at: "page-actions", text: "Press here to write a new packing list." },
      { at: "search", text: "Find a packing list by its title here." },
      { at: "list", text: "Press one to change its text, its photo or its Amazon link." },
    ],
  },
  "admin.faqs": {
    title: "FAQs",
    version: 1,
    steps: [
      { at: "page-actions", text: "Add a question here; More has the categories and the advisor’s view." },
      { at: "search", text: "Look here first: the question may already be answered." },
      { at: "list", text: "Press a question to change it; advisors see only published ones." },
    ],
  },
  "admin.pdf-optimizer": {
    title: "PDF Optimizer",
    version: 1,
    steps: [
      { at: "page-title", text: "This makes a heavy PDF light enough to email." },
      { at: "tool-drop", text: "Drop your PDF here, or press to choose it." },
      { at: "tool-note", text: "Your files stay on this computer." },
    ],
  },
  "admin.email-images": {
    title: "Email Images",
    version: 1,
    steps: [
      { at: "page-title", text: "This puts the pictures of an email online, so they show in every inbox." },
      { at: "tool-drop", text: "Drop the .zip of your email here, and you get it back ready to paste." },
      { at: "tool-hint", text: "The .zip comes from the program where you made the email." },
    ],
  },
} satisfies Record<string, Tour>;

export type TourName = keyof typeof TOURS;
export type TourRow = { tour: string; status: string; version: number; last_step: string | null };

/** Whose tours these are. An account is one or the other. */
export type TourSide = "hub" | "admin";
export const tourSide = (name: string) => name.split(".")[0] as TourSide;

/** What this person should see on a page: the tour, the note about something new, or nothing. */
export function tourDue(name: TourName, seen: TourRow[]): "tour" | "news" | null {
  if (seen.some((r) => r.tour === `${tourSide(name)}.all`)) return null;
  const row = seen.find((r) => r.tour === name);
  if (!row || row.status === "started") return "tour";
  const tour: Tour = TOURS[name];
  return tour.news && row.version < tour.version ? "news" : null;
}
