/**
 * The game's privacy notice (#244): all of its words, in one place, so the wording can change
 * without touching UI code. `PrivacyNotice.tsx` only lays it out.
 *
 * Every statement was checked against the code when it was written (see #244's pull request);
 * keep it true when the code changes. `tests/privacy-notice.test.tsx` pins the numbers that come
 * from code (the chat lines sent, the reconnect window, the log size) to their sources.
 *
 * The contact address is the owner's choice, public on purpose (#248). It is drawn as a mailto
 * link, tall enough to tap.
 */

/**
 * A paragraph, a bulleted list, or a paragraph that ends in an email address (drawn as a mailto
 * link): `before`, the address, then `after`.
 */
export type PrivacyBlock =
  string | { list: readonly string[] } | { before: string; email: string; after: string };

export interface PrivacySection {
  heading: string;
  body: readonly PrivacyBlock[];
}

export interface PrivacyNoticeText {
  kicker: string;
  title: string;
  updated: string;
  intro: string;
  sections: readonly PrivacySection[];
}

/** Where questions about the notice go (owner decision on #248; public by the owner's choice). */
export const PRIVACY_CONTACT = 'privacy@pumpkinpatchgames.com';

export const PRIVACY_NOTICE: PrivacyNoticeText = {
  kicker: 'Privacy',
  title: 'Privacy notice',
  updated: 'Last updated 25 December 2026',
  intro:
    'Forest Chihuahuas: Hollowman is a browser game. This notice explains what it keeps on your ' +
    'device, what it sends when you play online, and where chat goes when the Hollowman listens.',
  sections: [
    {
      heading: 'The short version',
      body: [
        {
          list: [
            'No accounts, no logins, no ads, and no analytics or tracking.',
            'Single player runs entirely in your browser.',
            'Online games live only in the game server’s memory and are gone when the game ends.',
            'If the host leaves “The Hollowman listens” on, recent in-game chat is sent to ' +
              'Anthropic’s AI service to write the Hollowman’s lines.',
          ],
        },
      ],
    },
    {
      heading: 'On your device',
      body: [
        'The game keeps these in your browser’s storage, on your device:',
        {
          list: [
            'Your settings: graphics, controls, combat and gore options, sound volumes and ' +
              'touch-control layout.',
            'Your display name and character look. They leave your device only when you host ' +
              'or join an online game.',
            'That you confirmed you are 18 or older, so the content warning doesn’t show on ' +
              'every visit.',
            'While you are in an online game, a reconnect ticket (the game code and a token) for ' +
              'that browser tab only, so a reload can put you back in your seat. It is removed ' +
              'when you leave the game or close the tab.',
          ],
        },
        'The game sets no cookies. To delete everything above, clear this site’s data in your ' +
          'browser’s settings.',
      ],
    },
    {
      heading: 'Playing online',
      body: [
        'When you host or join a game, your browser connects to this site’s game server and ' +
          'sends it:',
        {
          list: [
            'your display name and character look;',
            'your controls and actions as you play;',
            'your chat messages and pings.',
          ],
        },
        'The server shares your name, look, chat, pings and what your character does with the ' +
          'other players in your game. Games are never saved: each one exists only in the ' +
          'server’s memory and is discarded when it ends. If you drop out, your seat is held ' +
          'for 3 minutes so you can rejoin.',
      ],
    },
    {
      heading: 'The Hollowman’s chat (AI)',
      body: [
        'In online games the Hollowman can join the text chat under an ordinary-looking name. ' +
          'His lines are written by Claude, an AI model made by Anthropic.',
        'While the host has “The Hollowman listens” switched on (it is on by default), each ' +
          'time he is about to speak the game server sends Anthropic’s API:',
        {
          list: [
            'the last 30 in-game chat messages, each with the sender’s display name and the ' +
              'message text;',
            'his own recent lines, and where the game is (the day, the time of day and the ' +
              'camp’s tier).',
          ],
        },
        'Nothing else about you is sent. Only the game server talks to Anthropic, never your ' +
          'browser, so your IP address and device details are not sent. Lobby chat is never ' +
          'sent.',
        'When the host switches it off, nothing is sent and he stays out of chat. The setting ' +
          'is fixed once the game starts. If the server has no Anthropic key set up, nothing is ' +
          'sent and he uses prewritten lines instead. He also goes quiet for the rest of the ' +
          'game if a player seems to be in real distress.',
        'Anthropic handles what it receives under its own terms and privacy policy. Don’t type ' +
          'anything in chat that you wouldn’t want shared.',
      ],
    },
    {
      heading: 'Server logs',
      body: [
        'To keep the game running, the site’s servers write technical logs:',
        {
          list: [
            'for each request to the site: the time, your IP address, what your browser sent ' +
              'with the request (such as its user agent) and the address it asked for, which ' +
              'can include a game code;',
            'for each game: its code, the number of players and performance timings.',
          ],
        },
        'The logs don’t contain chat messages or display names. They are kept on the server ' +
          'only in files of limited size (about 50 MB for each service): the oldest entries are ' +
          'deleted automatically as new ones are written. The servers are hosted on Amazon Web ' +
          'Services (AWS).',
      ],
    },
    {
      heading: 'What we don’t collect',
      body: [
        {
          list: [
            'No accounts, passwords or email addresses.',
            'No advertising, analytics or tracking scripts. The game loads everything from ' +
              'this site.',
            'Nothing is sent anywhere else, apart from the Hollowman’s chat described above.',
          ],
        },
        'Hollowman is made for adults (18+) only.',
      ],
    },
    {
      heading: 'Questions',
      body: [
        {
          before: 'For questions about this notice or your data, contact ',
          email: PRIVACY_CONTACT,
          after: '.',
        },
        'This notice changes when the game does; the date at the top shows the latest version.',
      ],
    },
  ],
};
