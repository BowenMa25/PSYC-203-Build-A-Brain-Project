(function () {
// All written content for the explorer and the guided tour.
// Edit wording here — no other file needs to change.
//   represents: the one idea this part stands for (shown big)
//   how:        a short explanation of HOW the piano part shows that idea
//   listen:     label for the play button

const TOPICS = {
  attention: { label: 'Attention', className: 'tag-attention' },
  memory: { label: 'Memory', className: 'tag-memory' },
  both: { label: 'Attention & Memory', className: 'tag-both' },
};

const PARTS = {
  keys: {
    name: 'The Keys',
    represents: 'Everything that reaches your senses',
    topic: 'attention',
    how: `<p>Any of the 88 keys can sound at any moment, just as the world is always offering
      sights and sounds. A pianist only has <strong>ten fingers</strong>, though. Attention has a limited
      capacity too, so something has to be chosen.</p>`,
    listen: 'Hear four stimuli arrive',
    demo: 'keys',
  },

  hammers: {
    name: 'The Hammers',
    represents: 'Sensory memory: the brief echo of what you just heard',
    topic: 'memory',
    how: `<p>A hammer strikes the string and bounces away within milliseconds, yet the string
      <strong>keeps ringing</strong>. Sensory memory works the same way: it holds a vivid copy of a sound
      for a few seconds after the sound itself is gone. Unless attention picks that echo up, it fades.</p>`,
    listen: 'Hear the echo linger',
    demo: 'hammers',
  },

  dampers: {
    name: 'The Dampers',
    represents: 'Filtering: blocking what isn’t selected',
    topic: 'attention',
    how: `<p>Let go of a key and a felt damper drops onto the string, so the sound <strong>stops
      completely</strong>. This is early selection (Broadbent's filter). Information that isn't chosen is
      shut out right away, before it has any chance to be remembered.</p>`,
    listen: 'Compare held and released notes',
    demo: 'dampers',
  },

  unacorda: {
    name: 'Left Pedal · Una Corda',
    represents: 'Tuning out: turning the world down, not off',
    topic: 'attention',
    how: `<p>The soft pedal shifts the action so every note comes out <strong>quieter and duller</strong>.
      The sounds are still there, just turned down. This is how the brain tunes out background noise
      (Treisman's attenuation).</p>
      <p>Something important, like <strong>your own name</strong> called across a noisy room, can
      still <strong>break through</strong> the filter.</p>`,
    listen: 'Hear your “name” break through',
    demo: 'unacorda',
    pedal: 'unaCorda',
  },

  sostenuto: {
    name: 'Middle Pedal · Sostenuto',
    represents: 'Selective attention → what you keep in working memory',
    topic: 'both',
    how: `<p>The middle pedal keeps ringing <strong>only the notes you are holding at the moment you
      press it</strong>, and everything played afterward fades normally.</p>
      <p>This is attention choosing a few things and keeping them <strong>active in working memory</strong>
      while everything else passes by. Working memory only holds about <strong>7 ± 2 chunks</strong>
      (Miller, 1956), so the meter below warns you if you try to hold more.</p>`,
    listen: 'Catch a chord and keep it',
    demo: 'sostenuto',
    pedal: 'sostenuto',
  },

  sustain: {
    name: 'Right Pedal · Sustain',
    represents: 'No selection: overload and interference',
    topic: 'both',
    how: `<p>The right pedal lifts <strong>every</strong> damper at once, so nothing is filtered. Fast notes
      pile up and blur into a smear of sound.</p>
      <p>When attention doesn't select, memories <strong>interfere</strong> with each other and none of
      them stays clear. Remembering well depends on leaving things out.</p>`,
    listen: 'Hear the blur, then the clarity',
    demo: 'sustain',
    pedal: 'sustain',
  },

  pins: {
    name: 'The Tuning Pins',
    represents: 'Long-term memory: holding, drifting, re-tuning',
    topic: 'memory',
    how: `<p>A tuning pin holds a string at its pitch for months, like a <strong>consolidated
      long-term memory</strong>. Without upkeep, the string slowly <strong>drifts</strong> out of tune,
      the way memories fade or get distorted.</p>
      <p>Attentive practice re-tunes it. Careless practice sets it slightly wrong.</p>`,
    listen: 'Hear a memory drift and return',
    demo: 'pins',
  },

  desk: {
    name: 'The Music Desk & Score',
    represents: 'Memory guides attention: knowing what comes next',
    topic: 'both',
    how: `<p>Music you already know is stored in <strong>long-term memory</strong>, and it creates
      <strong>expectations</strong>. Those expectations steer attention: you listen for the note you know
      is coming, and you can often hear it in your head before it's played.</p>`,
    listen: 'Test your musical memory',
    demo: 'desk',
  },

  lid: {
    name: 'The Lid',
    represents: 'Alertness: how much capacity attention has',
    topic: 'attention',
    how: `<p>With the lid open, the piano carries across the room. Closed, the same strings sound
      <strong>muffled</strong>.</p>
      <p>Alertness works the same way. When you're rested, attention has more capacity, and when you're
      tired, less gets through, so less gets remembered.</p>`,
    listen: 'Close and open the lid',
    demo: 'lid',
  },
};

// Order in the side list
const PART_ORDER = ['keys', 'hammers', 'dampers', 'unacorda', 'sostenuto', 'sustain', 'pins', 'desk', 'lid'];

// Guided tour. Steps with `part` reuse that part's text above.
const TOUR = [
  {
    view: 'overview',
    title: 'The Piano as a Brain',
    represents: 'From the key you press to what you remember',
    text: `<p>This piano is a brain. Each stop on the tour shows one part of it: <strong>which kind
      of attention or memory</strong> it represents, and <strong>how</strong>.</p>
      <p>At each stop, press <strong>▶ Listen</strong> to hear the idea. Take your time, since nothing moves
      on until you click <em>Next</em>.</p>`,
  },
  { part: 'keys' },
  { part: 'hammers' },
  { part: 'dampers' },
  { part: 'unacorda' },
  { part: 'sostenuto' },
  { part: 'sustain' },
  { part: 'pins' },
  { part: 'desk' },
  { part: 'lid' },
  {
    view: 'overview',
    title: 'Thank You for Listening',
    represents: 'Attention and memory, playing together',
    text: `<p>Thank you for taking the tour.</p>
      <p><strong>Attention</strong> (the dampers, the soft pedal, and the sostenuto) decides which sounds
      keep ringing. <strong>Memory</strong> (the tuning pins and the score you already know) tells attention
      what to listen for next. Neither one works without the other.</p>
      <p>Feel free to explore the piano on your own: click any part, play the keys, and try the pedals.</p>`,
    demo: 'finale',
    listen: 'A closing cadence',
    final: true,
  },
];

// Camera viewpoints [position, target]
const VIEWS = {
  overview: [[2.15, 2.05, 2.2], [0, 0.72, -0.75]],
  keys: [[0.85, 1.45, 1.3], [0.05, 0.7, 0.0]],
  hammers: [[0.42, 1.5, 0.16], [-0.07, 0.77, -0.17]],
  dampers: [[0.85, 1.4, 0.35], [-0.1, 0.8, -0.35]],
  unacorda: [[0.6, 0.42, 0.85], [0, 0.12, -0.25]],
  sostenuto: [[0.6, 0.42, 0.85], [0, 0.12, -0.25]],
  sustain: [[0.6, 0.42, 0.85], [0, 0.12, -0.25]],
  pins: [[0.65, 1.25, 0.25], [0.0, 0.78, -0.06]],
  desk: [[0.0, 1.32, 0.78], [0, 1.12, -0.22]],
  lid: [[2.6, 1.7, -0.4], [0, 1.15, -1.0]],
};

Object.assign(window.GM = window.GM || {}, { TOPICS, PARTS, PART_ORDER, TOUR, VIEWS });
})();
