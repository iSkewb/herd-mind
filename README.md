# Herd Mind

A Jackbox-style party game. One screen hosts, everyone plays on their phone.

Each round, everyone ranks five things. You score for matching the group's average ranking. One player is secretly the **black sheep**: they score for straying from the herd, without getting caught. After each round everyone's ranking is shown, and at the end everyone votes on who the black sheep was. Computer players can fill in when there are only two of you.

Play it at **https://iskewb.github.io/herd-mind/**

## How to play
1. On the TV or laptop, open the site and tap **Create room on this TV**.
2. Everyone opens the site on their phone, types their name and the 4-letter code, and taps **Join room**.
3. The TV starts the game. Add computer players in the lobby if you need at least 3 players.

Computer players run on the host device, so keep that screen open during the game.

## Rules

Each round has five things to rank in a stated direction, like "Pizza toppings: best to worst."

1. **Gut check (20 s).** Everyone ranks honestly on their phone. Nobody sees it.
2. **Argue (40 s).** Talk it out loud: what does this group honestly think? No reading out your whole ranking. Share opinions and make your case, but don't recite your list.
3. **Final rank (30 s).** Rank again, guessing the herd's honest gut ranking. You score up to 12 for getting close.
4. **Reveal.** The TV shows the herd's gut ranking, the ranking after arguing, and the black sheep's mission.

The **black sheep** doesn't count toward the herd. After the gut check it gets a secret mission, like "move Pineapple from #2 down to #4 or lower," and scores 8 if the herd's final ranking moves that far. With 5 or more players the mission is only one spot (for example #2 down to #3 or lower). Individual rankings and scores stay hidden until the end.

After round 3 the flock can accuse someone: catch the black sheep and the game ends early. A final vote follows round 5. Each vote on the black sheep is +4; each vote it dodges is +3 for it.

Test bots are for trying the game alone; they don't argue.

## One-time Firebase setup (free)

The game uses Firebase Realtime Database to keep everyone's phone in sync. This setup stays on the free **Spark** plan, which needs no credit card and can't bill you. If a limit were ever reached, the game would just pause until the next day or month. **Never click "Upgrade" to the Blaze plan.**

1. Go to https://console.firebase.google.com and click **Create a project**. Name it `herd-mind`. You can turn off Google Analytics.
2. **Turn on anonymous sign-in:** Build > Authentication > Get started > Sign-in method > **Anonymous** > Enable > Save.
3. **Allow the site:** in Authentication > Settings > Authorized domains, click Add domain and enter `iskewb.github.io`.
4. **Create the database:** Build > Realtime Database > Create database. Pick a United States location and **Start in locked mode**.
5. **Paste the rules:** in the database's **Rules** tab, replace everything with the contents of [`database.rules.json`](database.rules.json) and click Publish.
6. **Get the config:** Project settings (gear icon) > General > Your apps > the `</>` web icon. Name the app `herd-mind` and leave Firebase Hosting unchecked. Copy the `firebaseConfig` values into [`config.js`](config.js). Make sure `databaseURL` is included.

The values in `config.js` are designed to be public. The database rules and anonymous sign-in are what protect the data.

### Free plan limits
- 100 people connected at the same time
- 10 GB downloaded per month
- 1 GB stored

A game sends only tiny bits of text (names, rankings, votes), so normal game nights use a tiny fraction of this.

## Testing without Firebase
Until `config.js` is filled in, the site runs in **test mode**: open it in several tabs of one browser, and each tab is a different player. Add `?fast` to the address for short timers and two rounds.

## Adding prompts
Edit [`prompts.js`](prompts.js). Each line is a category, a direction (what #1 means), then exactly five items.
