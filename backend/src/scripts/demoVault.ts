/**
 * The demo vault: everything the seeded account contains, as plain data.
 * seed.ts encrypts it and writes it to the database.
 *
 * All people, places of work and numbers are made up. Some notes refer to each
 * other on purpose (the sprint deadline, the Lisbon trip), so the AI chat has
 * questions to answer that need more than one note.
 */

// ─── TipTap builders ──────────────────────────────────────────────────────────

export interface Mark {
  type: string;
  attrs?: Record<string, unknown>;
}

export interface DocNode {
  type: string;
  attrs?: Record<string, unknown>;
  content?: DocNode[];
  marks?: Mark[];
  text?: string;
}

// Inline formatting, so the notes below stay readable:
// **bold**  *italic*  `code`  ==highlight==  ~~strike~~  [text](https://url)
const INLINE =
  /\*\*(.+?)\*\*|\*(.+?)\*|`(.+?)`|==(.+?)==|~~(.+?)~~|\[(.+?)\]\((.+?)\)/g;

function inline(source: string): DocNode[] {
  const nodes: DocNode[] = [];
  const push = (text: string, mark?: Mark) => {
    if (text) nodes.push({ type: 'text', text, ...(mark && { marks: [mark] }) });
  };

  let last = 0;
  for (const m of source.matchAll(INLINE)) {
    const index = m.index ?? 0;
    push(source.slice(last, index));
    if (m[1]) push(m[1], { type: 'bold' });
    else if (m[2]) push(m[2], { type: 'italic' });
    else if (m[3]) push(m[3], { type: 'code' });
    else if (m[4]) push(m[4], { type: 'highlight' });
    else if (m[5]) push(m[5], { type: 'strike' });
    else if (m[6]) push(m[6], { type: 'link', attrs: { href: m[7] } });
    last = index + m[0].length;
  }
  push(source.slice(last));
  return nodes;
}

const p = (text: string): DocNode => ({
  type: 'paragraph',
  content: inline(text),
});
const h = (level: 1 | 2 | 3, text: string): DocNode => ({
  type: 'heading',
  attrs: { level },
  content: inline(text),
});
const list = (type: string, items: string[]): DocNode => ({
  type,
  content: items.map((item) => ({ type: 'listItem', content: [p(item)] })),
});
const ul = (...items: string[]) => list('bulletList', items);
const ol = (...items: string[]) => list('orderedList', items);
const quote = (text: string): DocNode => ({
  type: 'blockquote',
  content: [p(text)],
});
const code = (language: string, text: string): DocNode => ({
  type: 'codeBlock',
  attrs: { language },
  content: [{ type: 'text', text }],
});
const hr = (): DocNode => ({ type: 'horizontalRule' });
// "x " at the start of an item means it is ticked.
const tasks = (...items: string[]): DocNode => ({
  type: 'taskList',
  content: items.map((item) => ({
    type: 'taskItem',
    attrs: { checked: item.startsWith('x ') },
    content: [p(item.replace(/^x /, ''))],
  })),
});
// The first row is the header.
const table = (...rows: string[][]): DocNode => ({
  type: 'table',
  content: rows.map((row, i) => ({
    type: 'tableRow',
    content: row.map((cell) => ({
      type: i === 0 ? 'tableHeader' : 'tableCell',
      content: [p(cell)],
    })),
  })),
});

// ─── Tree types ───────────────────────────────────────────────────────────────

export interface DemoFile {
  type: 'file';
  title: string;
  daysAgo: number; // when it was written, counted back from the seed run
  status?: 'archived' | 'deleted';
  body: DocNode[];
}

export interface DemoFolder {
  type: 'folder';
  title: string;
  children: DemoItem[];
}

export type DemoItem = DemoFile | DemoFolder;

const file = (
  title: string,
  daysAgo: number,
  body: DocNode[],
  status?: DemoFile['status'],
): DemoFile => ({ type: 'file', title, daysAgo, body, status });

const folder = (title: string, ...children: DemoItem[]): DemoFolder => ({
  type: 'folder',
  title,
  children,
});

// ─── The vault ────────────────────────────────────────────────────────────────

export const demoVault: DemoItem[] = [
  file('Welcome to BlackCloud', 60, [
    h(1, 'Welcome to BlackCloud'),
    p(
      'This is a private place to write. Your notes are ==encrypted on your device== before they are saved, so nobody else can read them, including us.',
    ),
    h(2, 'What you can do here'),
    ul(
      '**Organize** notes in folders, and drag them where you want them',
      '**Format** with headings, lists, tables, code and highlights',
      '**Archive** what you are done with, and restore it later',
      '**Export** your vault whenever you like',
    ),
    h(2, 'Try it out'),
    tasks(
      'x Open this note',
      'Create a folder and move a note into it',
      'Pick a theme in Settings',
      'Lock your vault, then unlock it again',
    ),
    h(2, 'One thing to remember'),
    quote(
      'Your password protects the key to your notes. If you forget it, we cannot recover them for you. **Keep it somewhere safe.**',
    ),
  ]),

  folder(
    'Work',
    folder(
      'Meetings',
      file('Sprint 12 planning', 6, [
        h(1, 'Sprint 12 planning'),
        p('**Present:** Priya, Marcus, Elena, me'),
        h(2, 'Goal'),
        p('Get the new checkout flow in front of real customers.'),
        h(2, 'Decisions'),
        ul(
          'The deadline moves from Friday the 13th to ==Wednesday the 18th==. Payment testing needs three more days.',
          'Gift cards are out of this sprint. They go to Sprint 13.',
          'We release to 10% of customers first, then everyone after 48 hours without problems.',
        ),
        h(2, 'Who does what'),
        table(
          ['Task', 'Owner', 'Estimate'],
          ['Payment form', 'Marcus', '3 days'],
          ['Order summary page', 'Elena', '2 days'],
          ['Error messages', 'Me', '1 day'],
          ['Test plan', 'Priya', '2 days'],
        ),
        h(2, 'Risks'),
        p(
          'The payment provider has a maintenance window on the 16th. If it overruns, we lose a day of testing.',
        ),
      ]),
      file('Sprint 11 retro', 8, [
        h(1, 'Sprint 11 retro'),
        h(2, 'Went well'),
        ul(
          'Search is twice as fast since the index change',
          'Pairing on the hard tickets. We should keep doing it',
        ),
        h(2, 'Did not go well'),
        ul(
          'Three tickets were still in review on the last day',
          'The test environment was down for most of Tuesday',
        ),
        h(2, 'We will try'),
        tasks(
          'x No new tickets in the last two days of a sprint',
          'x Reviews get answered within one working day',
          'Elena sets up an alert for the test environment',
        ),
      ]),
      file('1:1 with Priya', 4, [
        h(1, '1:1 with Priya'),
        ul(
          'She is happy with how the checkout work is going, and agrees that moving the date was right',
          'I would like to lead a project next quarter. She suggested the ==customer portal==',
          'I should write a one-page proposal for it before our next talk',
          'Vacation is approved: I am away from the 21st to the 25th',
        ),
        h(2, 'Feedback for me'),
        p(
          'Speak up earlier when something is blocked. I waited two days on the API access before I asked for help.',
        ),
      ]),
      file('Q4 planning meeting', 12, [
        h(1, 'Q4 planning meeting'),
        p('Rough notes, typed during the call. Needs cleaning up.'),
        p(
          'So we started a bit late because of the room, and then Priya went through the numbers from last quarter, which were basically fine, sign-ups were up 14% but a lot of people are dropping off in checkout, something like 38% of carts get abandoned on the payment step, which everyone agreed is the thing we need to fix first before we do anything else.',
        ),
        p(
          'Marcus said that a lot of the support tickets are also about payments, mostly people who do not understand the error messages, and he thinks we could cut the tickets by maybe a third if the messages were just clearer, and Elena agreed and said she had already sketched some ideas for that.',
        ),
        p(
          'There was a long discussion about the mobile app. Tom from sales really wants it this quarter because two big customers keep asking, but we do not have anyone who has built one before, and hiring takes at least two months, so in the end we said not this quarter, but we will look at making the website work better on phones, which is most of what people want anyway.',
        ),
        p(
          'Budget came up at the end. We have 24,000 left for the year and Priya wants to keep 8,000 of that in reserve, so there is 16,000 to spend, and most of that will probably go to the security audit, which has to happen before December because of the contract with Northwind.',
        ),
        p(
          'Next steps, I think: Elena shares the error message sketches, Marcus pulls the list of payment tickets, Priya gets quotes for the audit, and I write up the plan for the checkout work. We meet again in two weeks.',
        ),
      ]),
    ),
    folder(
      'Projects',
      file('Launch checklist', 3, [
        h(1, 'Checkout launch checklist'),
        h(2, 'Before'),
        tasks(
          'x Payment form works with all three card types',
          'x Error messages reviewed by support',
          'Load test with 500 orders at once',
          'Write the rollback steps down',
          'Tell support when we go live',
        ),
        h(2, 'On the day'),
        tasks(
          'Turn it on for 10% of customers',
          'Watch the error rate for two hours',
          'Post an update in the team channel',
        ),
        h(2, 'After'),
        tasks(
          'Turn it on for everyone after 48 hours',
          'Remove the old checkout code',
          'Celebrate with cake',
        ),
      ]),
      file('Rate limiting design', 18, [
        h(1, 'Rate limiting for the public API'),
        h(2, 'Problem'),
        p(
          'One customer script sent 90,000 requests in an hour and slowed the API down for everybody.',
        ),
        h(2, 'Proposal'),
        p(
          'A token bucket for each API key. Every key gets a bucket that refills at a steady rate, so short bursts are fine and constant hammering is not.',
        ),
        code(
          'typescript',
          [
            'function allowRequest(bucket: Bucket, now: number): boolean {',
            '  const elapsed = (now - bucket.updatedAt) / 1000;',
            '  const refilled = bucket.tokens + elapsed * bucket.refillRate;',
            '',
            '  bucket.tokens = Math.min(bucket.capacity, refilled);',
            '  bucket.updatedAt = now;',
            '',
            '  if (bucket.tokens < 1) return false;',
            '  bucket.tokens -= 1;',
            '  return true;',
            '}',
          ].join('\n'),
        ),
        h(2, 'Limits'),
        table(
          ['Plan', 'Requests per minute', 'Burst'],
          ['Free', '60', '20'],
          ['Team', '600', '100'],
          ['Business', '3,000', '500'],
        ),
        p('Over the limit, we answer `429` with a `Retry-After` header.'),
        h(2, 'Still open'),
        ul(
          'Do we count failed requests?',
          'Where do the buckets live once we run more than one server?',
        ),
      ]),
      file('Customer portal ideas', 2, [
        h(1, 'Customer portal ideas'),
        p('For the proposal I promised Priya.'),
        ul(
          'Customers download their own invoices. This is the top request in support',
          'Change the billing address without writing to us',
          'See the status of an open ticket',
        ),
        p('**Smallest useful version:** invoices only. Two people, four weeks.'),
      ]),
    ),
  ),

  folder(
    'Personal',
    folder(
      'Lisbon trip',
      file('Itinerary', 10, [
        h(1, 'Lisbon, 21st to 25th'),
        p('Staying in Alfama, near the Santa Luzia viewpoint. Check-in from 15:00.'),
        table(
          ['Day', 'Morning', 'Afternoon'],
          ['Sat', 'Flight, lands 11:40', 'Walk around Alfama'],
          ['Sun', 'Belém Tower', 'Pastries, then the MAAT museum'],
          ['Mon', 'Train to Sintra', 'Pena Palace'],
          ['Tue', 'Tile museum', 'Surf lesson in Carcavelos'],
          ['Wed', 'Coffee and shopping', 'Flight home at 17:25'],
        ),
        h(2, 'Want to eat'),
        ul(
          'Grilled sardines somewhere small',
          'Bifana, the pork sandwich Sam keeps talking about',
          'Pastéis de nata, daily, for science',
        ),
        p('Tram 28 gets packed after 9. ==Go early or walk.=='),
      ]),
      file('Packing list', 9, [
        h(1, 'Packing list'),
        tasks(
          'x Passport',
          'x Plug adapter',
          'x Rain jacket',
          'Comfortable shoes, the hills are no joke',
          'Swimsuit for the surf lesson',
          'Sunscreen',
          'Book for the plane',
        ),
      ]),
      file('Trip budget', 9, [
        h(1, 'Trip budget'),
        table(
          ['What', 'Planned', 'Paid'],
          ['Flights', '€180', '€164'],
          ['Apartment, 4 nights', '€420', '€420'],
          ['Food', '€250', ''],
          ['Museums and Sintra', '€90', '€32'],
          ['Surf lesson', '€45', ''],
        ),
        p('**Total planned:** €985. Sam and I split the apartment.'),
      ]),
    ),
    folder(
      'Recipes',
      file('Weeknight green curry', 25, [
        h(1, 'Weeknight green curry'),
        p('*Serves 3, takes 25 minutes.*'),
        h(2, 'Ingredients'),
        ul(
          '3 tbsp green curry paste',
          '1 can of coconut milk',
          '400 g chicken thighs, or firm tofu',
          'A handful of green beans and one zucchini',
          'Fish sauce, lime, Thai basil',
        ),
        h(2, 'Steps'),
        ol(
          'Fry the paste in the thick part of the coconut milk until it smells great.',
          'Add the chicken and cook for five minutes.',
          'Add the rest of the milk and the vegetables. Simmer for ten minutes.',
          'Finish with fish sauce, lime juice and basil.',
        ),
        quote('Next time: less paste. Sam was sweating.'),
      ]),
      file('Sourdough, attempt 4', 16, [
        h(1, 'Sourdough, attempt 4'),
        p('The best one so far. Open crumb, a proper crust, still a bit flat.'),
        table(
          ['Ingredient', 'Amount'],
          ['Bread flour', '450 g'],
          ['Whole wheat flour', '50 g'],
          ['Water', '360 g'],
          ['Starter', '100 g'],
          ['Salt', '10 g'],
        ),
        h(2, 'What I changed'),
        ul(
          'Left it in the fridge overnight, 14 hours in total',
          'Baked with the lid on for 25 minutes, then 20 without',
        ),
        p('For attempt 5: shape it tighter and use the starter earlier.'),
      ]),
    ),
    file('Half marathon plan', 14, [
      h(1, 'Half marathon plan'),
      p('**Goal:** finish in under 2 hours. That is 5:40 per kilometre.'),
      table(
        ['Week', 'Tue', 'Thu', 'Sun'],
        ['1', '5 km easy', '6 km steady', '10 km'],
        ['2', '6 km easy', 'Hills, 6 times', '12 km'],
        ['3', '6 km easy', '8 km steady', '14 km'],
        ['4', '5 km easy', 'Rest', '16 km'],
      ),
      p(
        'My left knee was sore after the 12 km run. New shoes helped. If it comes back, take three days off and see a physio.',
      ),
    ]),
    file('Books', 20, [
      h(1, 'Books'),
      h(2, 'Reading'),
      p('*The Left Hand of Darkness* by Ursula K. Le Guin'),
      h(2, 'Next'),
      tasks(
        'Piranesi by Susanna Clarke',
        'The Code Book by Simon Singh',
        'Kitchen Confidential by Anthony Bourdain',
      ),
      h(2, 'Finished'),
      ul(
        '**Project Hail Mary** by Andy Weir. Read it in three days. Loved Rocky',
        '**Thinking, Fast and Slow** by Daniel Kahneman. Good, but too long',
      ),
    ]),
    file('Gift ideas', 11, [
      h(1, 'Gift ideas'),
      ul(
        '**Mum:** the blue teapot from the market, or a pottery class together',
        '**Sam:** a good chef knife. The old one is hopeless',
        '**Leo, turning 6:** a dinosaur book, a magnifying glass',
      ),
    ]),
  ),

  folder(
    'Study',
    file('Evolution essay', 5, [
      h(1, 'How natural selection shapes a population'),
      p('*First draft, due on the 27th. 1,500 words. Needs sources.*'),
      p(
        'Evolution is a thing that happens to all living things over a very long time. Animals change because they need to adapt to the environment. The ones that are the strongest survive, and this is called survival of the fittest, which was a very important idea.',
      ),
      p(
        'A good example is the peppered moth in England. Before the factories came, most of the moths were light, and this helped them hide on the trees. Then the trees got dark from the soot, and the light moths were easy to see, so birds ate them. After that there were more dark moths. When the air got cleaner, the light ones came back.',
      ),
      p(
        'Another example is bacteria. When you take antibiotics, most of them die, but some of them have a mutation and they survive. These ones make more bacteria, and then the antibiotic does not work any more. This is a big problem in hospitals today.',
      ),
      p(
        'In conclusion, natural selection is very important, and we can see it in many places, not only in the past but also now.',
      ),
      h(2, 'Feedback from Dr. Okafor'),
      ul(
        '"Need" is misleading. Individuals do not adapt because they need to. Variation comes first, then selection',
        '"Fittest" means leaving the most offspring, not being the strongest',
        'Add a source for the moths. Look up Kettlewell, and the later work by Majerus',
      ),
    ]),
    file('Cryptography basics', 22, [
      h(1, 'Cryptography basics'),
      h(2, 'Symmetric and asymmetric'),
      p(
        '**Symmetric:** one key locks and unlocks. Fast. **Asymmetric:** a public key locks, a private key unlocks. Slower, but you never have to share a secret.',
      ),
      h(2, 'Words to know'),
      table(
        ['Term', 'Meaning'],
        ['Hash', 'A one-way fingerprint of some data'],
        ['Salt', 'Random data added to a password before hashing'],
        ['KDF', 'Turns a password into a key, slowly on purpose'],
        ['Nonce', 'A number that must never repeat with the same key'],
      ),
      quote(
        'A system should be secure even if everything about it, except the key, is public. (Kerckhoffs)',
      ),
    ]),
    file('Spanish vocabulary', 7, [
      h(1, 'Spanish vocabulary'),
      table(
        ['Spanish', 'English', 'Example'],
        ['la cuenta', 'the bill', '¿Me trae la cuenta?'],
        ['tal vez', 'maybe', 'Tal vez mañana.'],
        ['quedarse', 'to stay', 'Me quedo en casa.'],
        ['ya', 'already, now', 'Ya voy.'],
      ),
      p('Keep mixing up **ser** and **estar**. Practise ten sentences a day.'),
    ]),
  ),

  folder(
    'Journal',
    file('A slow Sunday', 1, [
      h(1, 'A slow Sunday'),
      p(
        'Slept in, made pancakes, and did not look at my phone until noon. Went for a long walk by the river with Sam. The leaves are turning.',
      ),
      p(
        'I have been tense about work, and it helped to say it out loud. Most of it is the launch. Once that is done I want to keep one day a week like this.',
      ),
      p('**Grateful for:** the walk, the pancakes, an empty calendar.'),
    ]),
    file('Thinking about what is next', 13, [
      h(1, 'Thinking about what is next'),
      p(
        'I like my team, but I have been doing the same kind of task for a year. I want to be the person who shapes a project, not only the one who finishes the tickets.',
      ),
      p('What would make next year a good one?'),
      ol(
        'Lead something, even something small',
        'Run the half marathon',
        'Have a real conversation in Spanish',
      ),
    ]),
  ),

  file('Quick notes', 0, [
    h(1, 'Quick notes'),
    tasks(
      'Call the dentist',
      'x Renew the library card',
      'Water the plants before the trip',
      'Ask Marcus about the payment tickets',
    ),
    hr(),
    p('App idea: a map of benches with a good view.'),
  ]),

  // Fills the Archive and Trash pages.
  file(
    'Sprint 10 planning',
    34,
    [
      h(1, 'Sprint 10 planning'),
      p('**Goal:** make search faster.'),
      ul('Rebuild the search index', 'Cache the ten most common searches'),
    ],
    'archived',
  ),
  file(
    'Apartment hunting',
    75,
    [
      h(1, 'Apartment hunting'),
      table(
        ['Place', 'Rent', 'Notes'],
        ['Mill Street', '€950', 'Bright, but on the fifth floor with no lift'],
        ['Park Lane', '€1,020', 'Balcony. ==We took this one=='],
      ),
    ],
    'archived',
  ),
  file(
    'Old shopping list',
    30,
    [ul('Oat milk', 'Eggs', 'Coffee beans', 'Dish soap')],
    'deleted',
  ),
  file('Untitled draft', 19, [p('Something about clouds?')], 'deleted'),
];
