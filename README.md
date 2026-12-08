# Little Chef by Pista House — Website

Live at **https://www.littlechefs.in** (GitHub Pages, repo `mohddis/little-chef`).

## Files

```
index.html          Public website (journey, games, Instagram, blog, booking form)
blog.html           Blog list and blog posts
planner.html        Team Visit Planner: requests, confirmations, schedule, staff notice (PIN protected)
confirmation.html   The page a school opens from its confirmation link
assets/config.js    ALL settings: planner connection, Instagram, YouTube, phone
assets/blog.js      The 3 starter blog posts + blog helpers
assets/             Logos, mascot, illustrations
apps-script/Code.gs Backend that saves requests in Google Sheets and sends confirmation emails
CNAME               Connects the site to www.littlechefs.in
```

---

## 1. Visit Planner setup (about 10 minutes, once)

The planner keeps every request in a Google Sheet that only your team can see.

1. Go to **sheets.google.com** and create a blank sheet named **Little Chef Visits**.
2. In the sheet: **Extensions → Apps Script**. Delete the sample code, paste everything from
   `apps-script/Code.gs`, and click **Save**.
3. Click the **gear icon (Project Settings)** on the left. Scroll to **Script Properties → Add script property**:
   - `TEAM_PIN` → a PIN your team will use to open the planner (6–8 digits)
   - `TEAM_EMAIL` → the email that should get an alert for every new request (optional)

   Click **Save script properties**. Keep the PIN only here, never in GitHub.
4. Back in the editor (`< >` icon), choose **setup** in the function dropdown at the top and click **Run**.
   Allow the permissions Google asks for (it needs your sheet, and Gmail to send confirmations).
5. Click **Deploy → New deployment**. Gear icon → **Web app**.
   - Execute as: **Me**
   - Who has access: **Anyone**

   Click **Deploy** and copy the **Web app URL** (it ends in `/exec`).
6. On GitHub, open `assets/config.js` → pencil ✏️ → paste the URL between the quotes of `API_URL: ""` → **Commit changes**.

Open **https://www.littlechefs.in/planner.html** and enter the team PIN.

> After editing `Code.gs` later: **Deploy → Manage deployments → ✏️ → Version: New version → Deploy**.
> The URL stays the same.
>
> **Automatic reminder emails (once):** in Apps Script choose **installReminders** in the function dropdown → **Run**
> → allow the permission. Every morning at about 9 AM, schools with a confirmed visit the next day get a reminder email.

### Planner security

- Use a PIN of at least 8 digits, and change it if anyone leaves the team (Script Properties → `TEAM_PIN`).
- After 10 wrong PINs the planner locks for 15 minutes. To unlock it sooner, open Apps Script,
  choose **unlockPlanner** in the function dropdown and click **Run**.
- A sign-in lasts until **Lock** is tapped, the browser tab is closed, or 6 hours pass without use.
- The website accepts up to 30 booking requests per hour; above that, visitors are asked to call or WhatsApp.

### How the planner works

Little Chef factory visits are for **schools only**: the website form has no parent/family option, and
the backend rejects requests without a school name. (A future meal box for parents should get its own page.)

1. A school picks an **open date** on the website calendar and sends the form → it appears under **Requests** (and the team gets an email alert).
2. Tap **Confirm visit** → set date, batch time, students, teachers, staff reporting time.
3. The school automatically gets the **invitation email** (if they gave an email).
4. Tap **Send WhatsApp invitation** → WhatsApp opens with the invitation and their confirmation link.
   The invitation shows the programme name, school, date and time, group size, what's included,
   the factory's Google Maps link and the contact number.
5. The school opens the link and taps **"Yes, we confirm our visit"** → the planner shows **School confirmed**.
6. Before the visit: **⏰ WhatsApp reminder** sends a reminder on WhatsApp; **✉️ Email reminder** emails it.
   Reminder emails also go out automatically the morning before each visit once `installReminders` has been run (see below).
7. **Calendar** shows every booking by day, warns about double bookings, and lets you add a visit on any day. **Staff notice** prints the internal factory notice. **Schedule** shows the month table with totals.
8. After the visit tap **Mark done**. Phone bookings can be added with **Add visit**.

### Open dates on the booking calendar

The website calendar only lets schools pick open dates. A day is greyed out when:

- a school visit is already **Confirmed** (or Completed) on that day (one school per day, `MAX_VISITS_PER_DAY` in `Code.gs`),
- the team has **blocked** it (holidays, maintenance, staff training), or
- it is a **weekly closed day** (Sunday to start with).

Manage this in the planner's **🗓 Calendar** tab: tick the weekly closed days, block or open a range of dates
with a reason, or tap any day and use **Block this day** / **Open this day for bookings** (opening a Sunday
makes just that Sunday bookable). Blocked days are saved in the **Blocked Dates** tab of the Google Sheet.
Schools only see that a date is unavailable, never why or who booked it.

### Factory location link

The Google Maps link is `MAPS_URL` in `assets/config.js` **and** in `apps-script/Code.gs` (keep both the same).
For the exact pin: open the factory in Google Maps → **Share** → **Copy link**, then paste it into both places.
The programme name and the "what's included" list are also set in both files (`PROGRAM_NAME`, `INCLUDED`).

### Writing blog posts

Open the planner → **✍️ Blog** tab → **Write a post**. Add a title, category, cover photo (upload from
your phone or computer) and the text. Choose **Published** and save: the post appears on
littlechefs.in/blog and on the home page right away. Photos are stored in a Google Drive folder called
"Little Chef Blog Images". The three starter posts live in `assets/blog.js` (edit them on GitHub).

---

## 2. Live Instagram feed on the website

Instagram doesn't let websites read posts directly, so the site uses **Behold** (behold.so), which has a free plan.

1. Make sure `@littlechefbypistahouse` is a **Professional** account (Instagram → Settings → Account type → Business or Creator).
2. Sign up at **behold.so**, add a feed and connect the Instagram account.
3. Choose the **JSON** feed option and copy the feed URL (looks like `https://feeds.behold.so/XXXXXXXX`).
4. Paste it into `assets/config.js` → `INSTAGRAM_FEED_URL: ""` → **Commit changes**.

The "Fresh from our Instagram" section then shows your latest 8 posts and reels automatically.
Until then it shows Little Chef illustrations with a Follow button.

## 3. YouTube

When the channel is ready, paste its link into `YOUTUBE_URL` in `assets/config.js`. The YouTube button
appears in the footer automatically.

## 4. Domain

`CNAME` points the site to `www.littlechefs.in`. GoDaddy DNS: four **A @** records
(185.199.108.153 / .109.153 / .110.153 / .111.153) and **CNAME www → mohddis.github.io**.
Tick **Enforce HTTPS** in Settings → Pages once it becomes available.
