<a href="https://layerwise.app"><img src="https://layerwise.app/powered-by.png" alt="Powered by Layerwise" width="174" height="28"></a>

# Porchlight

Chat rooms for a club, a class, or a neighborhood of up to 300 people. Every room is a house on a street. Its windows light up when someone is in, it glows with the talk of the last hour, and a letter waits in the mailbox when something is for you. You count too: a window lights up as soon as you walk in.

- `/` opens onto the sample street.
- `/demo` is the whole app with a sample community, Alder Street. It runs in the browser and writes nothing to a server.
- `/dashboard` is your own community, for members.

1 copy of this project is 1 community.

## Start your own

You need Node.js 24 or later and pnpm.

1. Put your address in `ownerEmail`, and your name in `community.name`, in `src/porchlight.config.ts`. Change the name in `src/lib/site.ts` too.
2. Run `pnpm install`, then `pnpm db:migrate`, then `pnpm dev`. In Layerwise, the preview does this for you.
3. Open `/join` and make an account with the owner's address. Nothing opens until you enter the 6-digit code that was sent to it. In the local preview, codes and all other emails land in Email → Local.
4. Under your name, open the **Host desk**, then **Invitations**. Make a link and send it to a neighbor.

To hand the community to someone else, put their address in `ownerEmail`. If they are not a member yet, they join first. When they confirm their address and open the app, they become the owner, and the old owner stays on as a host.

The browser never gets `ownerEmail`. Everything in `config` is public, so don't put secrets there.

## Make it look like yours

`src/porchlight.config.ts` holds the community's name, the colors for evening and day, fonts, corner radius, the 9 houses, the first rooms, reactions, and every limit. After changing `colors`, `fonts`, or `radius`, run `pnpm theme`. It writes `src/styles/design-system.css`, so don't edit that file by hand.

Give each house a daytime `wall`, `roof`, and `door`. Evening colors are mixed from them. The drawings are in `src/components/street/house.tsx`.

## Who can see what

| | Member | Host | Owner |
| --- | --- | --- | --- |
| Read and write in open rooms | yes | yes | yes |
| Private rooms and direct messages | only the ones they are in | only the ones they are in | only the ones they are in |
| Rooms, invitations, reports, pausing, and removing people | no | yes | yes |
| Choosing hosts, and acting on hosts | no | no | yes |

- Joining takes an invitation link with an end date and a number of uses. A link holds a random 128-bit token, and only its hash is stored, so it is shown once. Set `join.openToAnyone` to `true` to drop this rule.
- Someone with a working link can read the Welcome room before joining, and nothing else.
- A private room does not exist for people outside it: not in lists, counts, search, photos, "who is around", errors, or the change log. That includes hosts and the owner. The host record says only "a private room".
- When someone reports a message, hosts see it with the lines around it. From a private conversation they see that 1 message and nothing else.
- Membership is read from the database on every request. A person who is paused or removed is stopped by their next request.
- Leaving deletes the account. The person chooses whether their messages stay, from "Someone who left", or go too.

All rules live in plain functions in `src/server/`, and `src/server/actions.ts` is the only way in. Each action there names who may ask.

Search finds whole words first, then words that start with what you typed, and never letters inside a word. `src/shared/find.ts` holds these rules for the server and the sample.

## How messages arrive

There are no websockets. The browser asks 1 question, "what is new since this cursor?", and gets messages, edits, deletions, reactions, reads, typing, and who is around, for every room at once. **Messages arrive in about 2 seconds.** In a test with 5 browsers and 100 messages, half arrived in 0.9 seconds, 95 of 100 in 1.5, and the slowest in 1.8.

- It asks every 1.5 seconds while people talk, slows down in steps to 15 seconds when nothing happens, and stops when the tab is hidden. It asks at once when you return or send.
- Tabs of the same person share 1 loop.
- Every message gets its ID in the browser, so sending it again never posts it twice. The server gives each message its number in the room, so every screen has the same order.
- Drafts and unsent messages stay in the browser through a reload or a lost connection.
- With 2 devices open, you are in the room you last walked into, typed in, or came back to.
- The change log keeps 24 hours. An older cursor loads the rooms again. Old entries are cleared during normal requests, so there is nothing to schedule.
- The cursor is encrypted. For 45 seconds it can stand in for the sign-in check, but never for the membership check. A device that signs out elsewhere can therefore hear new messages for up to 45 more seconds.

### What it costs

Measured with `pnpm measure`, for 100 people with the app open for 1 hour:

| | Database rows read | Requests |
| --- | --- | --- |
| Nobody says anything | 76,000 | 24,000 |
| Busy: all 100 in 1 room, 600 messages and 300 reactions | 2,112,600 | 240,000 |

A request with no news costs 2 queries that read 2 rows. The rest is "I am still here", written every 45 seconds, and the messages themselves.

### For a busier community

Change `polling` in the config. `steps` are the seconds between requests, from lively to silent, and `stepAfter` is how many quiet seconds pass before each next step. `[3, 6, 10, 15, 30]` halves the cost of a busy hour, and messages then take about 4 seconds. Raise `goneAfter` to 90 as well: it has to stay above `heartbeat` plus the longest step, or people seem to leave. Above 300 people, or if 1 second matters, replace the loop in `src/client/porch.ts` with a pushed connection. Everything else can stay.

## Catch up

After 18 hours away and 12 or more new messages, a room folds to what mattered. This is counting, not AI, and the rules are in `src/shared/counting.ts`:

1. everything that names you or answers you,
2. photos and polls,
3. the 4 messages with the most replies and reactions, if they have at least 3.

The last 2 messages always show, so you can join in. Change the numbers under `catchUp` in the config.

## Sample data

The sample is in `src/demo/`:

- `people.txt` has 1 person per line: `id|Name|About them|role`.
- `sample.ts` has the rooms, photos, and polls.
- `script/*.txt` has the talk, 1 file per room, named after the room's address. `direct.txt` has direct messages, and `more.txt` adds to several rooms.
- `replies.ts` has what neighbors answer when a visitor writes.

A script reads like a play:

```text
@34 12:05
nor: Found on the route: 1 glove, left, gray
sal#rights: What happens to the rights?
nor>rights: That's what I'd like to know ::😂15 ❤️3

nor: @sal have you checked your coat? [[snow-bike]]
```

| You write | It means |
| --- | --- |
| `@34 12:05` | What follows was said 34 days ago, starting at 12:05 |
| `!-20` | What follows starts 20 minutes before the visitor arrives |
| an empty line | A pause |
| `nor: words` | Nora says this. `nor` is her ID in `people.txt` |
| a line without a name | The message above goes on |
| `sal#rights:` | Gives this message a label |
| `nor>rights:` | Answers the message with that label, in the margin |
| `::😂15 ❤️3` | Reactions, at the end of the line |
| `[[snow-bike]]` | A photo from `sample.ts` |
| `{poll:party}` | A poll from `sample.ts` |
| `@sal` | Names someone |
| `~kitchen` or `~mar,jo` | Goes on in another room, or in a direct conversation between the visitor and these people |

To rename a neighbor, change the line in `people.txt`. The name changes everywhere it is shown, but not inside words that others wrote.

To replace a photo, save it as `public/photos/<name>-480.webp`, `-960.webp`, and `-1600.webp`, and change its entry and alt text in `sample.ts`. The sample always opens on Thursday, May 14, 2026, at 12:20 PM.

## Limits

| | |
| --- | --- |
| People | 300 |
| Message | 4,000 characters, 20 a minute per person |
| Editing | 15 minutes. Deleting works at any time |
| Photos | 4 per message, 10 MB each, JPEG, PNG, WebP, or GIF |
| Direct conversations | up to 8 people |
| Mention emails | 1 per person per day, 100 a day in total |

All of them are in the config. Layerwise has its own daily email limits too, and on the Free plan its limit of 20 app emails a day comes first.

Photos are made smaller in the browser, which leaves location data behind, and the server removes it again. They are private files, sent only after a membership check. Pictures behind links are never loaded.

Sign-up, sign-in, and invitation limits are counted in the database with a keyed hash of the address. Raw IP addresses are not stored.

## Emails

The app sends 3: a code to confirm an address, a code to reset a password, and "someone named you" when you have been away for more than a day. The last one has a link that turns it off. It goes out as a result of that message, so there are no scheduled tasks.

## Commands

| | |
| --- | --- |
| `pnpm dev` | Runs the app |
| `pnpm test` | Tests permissions, order, limits, the change log, and the sample |
| `pnpm measure` | Counts the database rows above |
| `pnpm theme` | Writes the design system from the config |
| `pnpm lint` and `pnpm check-types` | Check the code |
| `pnpm db:generate` and `pnpm db:migrate` | Change the database after editing `src/db/schema.ts` |
| `pnpm build` | Builds for publishing |

## Fonts

Both are in the project and use the SIL Open Font License 1.1.

- [Vollkorn](https://github.com/FAlthausen/Vollkorn-Typeface) by Friedrich Althausen, for names and headings
- [Atkinson Hyperlegible Next](https://github.com/googlefonts/atkinson-hyperlegible-next) by the Braille Institute, for messages

## Photos

All photos were cropped and given the same color treatment. The houses and the logo were drawn for this project.

| File | Source | Author | License |
| --- | --- | --- | --- |
| `aurora` | [Wikimedia Commons](https://commons.wikimedia.org/wiki/File:Aurora_at_Seagull_Lake,_Superior_National_Forest,_during_a_Wilderness_trip_on_October_7,_2024_(20241007-FS-MM-5).jpg) | Forest Service Photography | Public domain |
| `cabbages` | [Burst](https://burst.shopify.com/photos/green-cabbage-in-garden) | Shopify Partners | [Burst](https://www.shopify.com/stock-photos/licenses/shopify-some-rights-reserved) |
| `cat-home` | [Burst](https://burst.shopify.com/photos/comfortable-living-room-cat) | Brodie | [CC0](https://www.shopify.com/stock-photos/licenses/creative-commons) |
| `cat-out` | [Burst](https://burst.shopify.com/photos/orange-tabby-cat-prowling-through-grass-and-plants) | Alex Nirta | [Burst](https://www.shopify.com/stock-photos/licenses/shopify-some-rights-reserved) |
| `chain` | [Burst](https://burst.shopify.com/photos/bicycle-chain-rusted-and-covered-in-dirt) | Manprit Kalsi | [Burst](https://www.shopify.com/stock-photos/licenses/shopify-some-rights-reserved) |
| `green-bike` | [Burst](https://burst.shopify.com/photos/green-bike-by-water) | Brodie | [CC0](https://www.shopify.com/stock-photos/licenses/creative-commons) |
| `hammers` | [Wikimedia Commons](https://commons.wikimedia.org/wiki/File:Blacksmith_tools_arranged_on_a_rack_inside_a_workshop.jpg) | Shixart1985 | [CC BY 2.0](https://creativecommons.org/licenses/by/2.0/) |
| `muffins` | [Burst](https://burst.shopify.com/photos/fresh-muffins-in-tray) | Sarah Pflug | [Burst](https://www.shopify.com/stock-photos/licenses/shopify-some-rights-reserved) |
| `plow` | [Burst](https://burst.shopify.com/photos/drone-spies-plow-in-the-snow) | Matthew Henry | [Burst](https://www.shopify.com/stock-photos/licenses/shopify-some-rights-reserved) |
| `snow-bike` | [Burst](https://burst.shopify.com/photos/bicycle-covered-in-snow) | Matthew Henry | [Burst](https://www.shopify.com/stock-photos/licenses/shopify-some-rights-reserved) |
| `sourdough` | [Burst](https://burst.shopify.com/photos/hands-cradle-fresh-sourdough-bread) | Matthew Henry | [Burst](https://www.shopify.com/stock-photos/licenses/shopify-some-rights-reserved) |

The Burst license lets you copy, change, and share these photos for free, also in commercial work. It does not let you sell the photos themselves.
