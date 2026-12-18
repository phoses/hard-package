# Hard Package

Open **dist/Hard Package.html** in a WebGL 2 browser. The single file includes the game, fonts and license notices and works offline.

For development use Node 22.12 or newer and run `npm ci`, then `npm run dev`. Run `npm run build` to type-check and produce both the web build and the standalone file. Use `npm run preview` to serve the web build.

## Touch controls

On phones and tablets, open the hosted game in your browser. Tap a roll, then drag across the bench to unroll it. Select Scissors and swipe from one edge through the opposite edge. Drag the gift onto the sheet. Use one finger to fold, tape, fasten ribbon or write a card.

Twist or drag with two fingers on the bench to rotate the gift with any tool selected. Before the first fold, twist or drag horizontally to align it on the sheet. Lift both fingers to resume wrapping.

For one-finger controls, tap Turn or Move, drag on the bench, then tap the same button again to resume wrapping. Use − and + to zoom. Cancel exits the active view control or releases your tool and discards loose material. Tap Ⅱ to pause.

## Play

**Sandbox** includes all 13 presents with no time limit. Each Survival mode gives you 90 seconds to deliver as many gifts as possible.

- **Easy Survival** includes a book, game console, chocolate box, toy cube and pencil case.
- **Extreme Survival** includes building blocks, a football, toy car, toy robot, toy plane, barbell, space satellite and toy octopus.

All modes keep supplying new gifts. Press Esc to pause and return to the mode menu if you want to end your shift.

WASD rotates the entire package, even during a drag. Scroll to zoom, right-click to release, and press Esc to pause. Pick a tool with the mouse or keys 1–6.

1. Check the order in the upper left. Extreme Survival always requires the starred paper for the first sheet and at least one loop of the starred ribbon. In Easy Survival and Sandbox, the first gift in each group of four is free choice. The remaining three each request a particular paper, ribbon or name card. The matching option has a ★.
2. Select a patterned roll and drag it across the bench. Release, then select Scissors (2). Move the open blades onto the paper and click to cut from pivot to tip. Release to reopen, move forward and click again. Overlap the snips from one long edge to the other. Right-click to discard loose material. Scissors only cut loose paper and ribbon.
3. Hands (3) activates after every paper cut. Drag the gift onto the new sheet to add a layer. Hold A or D to turn it as you drag. Before folding, right-drag or use Q/E to turn the gift, and middle-drag to slide it across the sheet. Pull a side toward the gift to fold along its edge, or grab a paper corner for a 45° crease at the corresponding gift corner. Drag farther to fold over the top. Release to hold the fold. Pull a partly folded edge toward the gift again to finish it. Drag a folded flap back over itself to make another crease. You can repeat this as often as you like. Free folds inside the sheet are available before the first crease. After release, the next fold aims inward from the new grip. Pull an overhang down or toward the gift to tuck it around the edge. After the first fold, right-drag rotates the whole package and middle-drag moves it.
4. Drag tape across gold dots. Turn the gift to find hidden seams. Click a strip to peel it off. To patch a gap, cut a second sheet, select Paper again and click the gap. The main sheet must match any paper request. Rewrap to replace it.
5. Pull ribbon from a spool and cut it like paper. Select Hands or Ribbon to pick up the strip. Drag it across the gift to preview a loop, then release to fasten. If it’s too short, try another angle or pick another roll. A crossing second loop adds a bow. Either loop can meet a ribbon request.
6. Choose a blank card and write the recipient’s name with your mouse. Use Undo or Clear to correct it. After confirming, move the card over the gift. Its center follows the cursor and the card tilts to match the surface. Click to attach it, or right-click to cancel. Choose Card again to reposition it. Changing designs retains your handwriting. The game compares your strokes with the letters of the name and rates them while you write. Clear, correct writing earns up to 60 points. Where you place the card earns up to 40. Scribbles and wrong names can still be delivered but earn few or no writing points.
7. Send the gift to Santa. Failed checks leave the package on the bench for repairs. Each accepted gift earns up to 1,000 points. In Survival, valid gifts sent before the clock runs out count even if Santa is still checking them.

The included track `decembers_quiet_pulse.mp3` loops during each shift and pauses with the game. Use the music note in the upper right to mute or unmute it.

## Highscores

Both Survival modes have an online top 10. After a shift with at least one delivery, enter a name to save your score. The trophy on the start screen opens the lists.

Scores live in Cloud Firestore under `highscores/{easy|extreme}/scores`. The game calls its REST API from src/highscores.ts. The rules in firestore.rules let anyone read the top 10 and add a plausible score, but nobody can change or delete one. Scores come from the browser, so a determined player can still fake one. Delete unwanted entries in the Firebase console.

Builds only show highscores when `VITE_FIREBASE_PROJECT_ID` is set. The deploy workflow sets it. For local builds, including the standalone file, add it to `.env.local`. The project ID is not secret.

## Deployment

Every push to `main` runs the unit tests, builds the game and deploys it to Firebase Hosting along with the Firestore rules. The first deploy creates the Firestore database in the location set in firebase.json (`eur3`, Europe). The location can't be changed later. You can also start the workflow by hand from the Actions tab. It needs two GitHub Actions secrets in the repository:

- `FIREBASE_PROJECT_ID` with the Firebase project ID.
- `FIREBASE_TOKEN` with the token printed by `npx firebase-tools@14.27.0 login:ci`. Sign in with a Google account that can deploy to the project, and never commit the token.

## Tests and tuning

- `npm test` exercises gift selection, coverage, folding, cuts, tape, repairs, scoring and timing.
- `npm run test:highscores` checks the Firestore rules and highscore screens against the local emulator. It needs Java.
- After building, `node tests/mobile.mjs` checks touch input and phone layouts in headless Edge.
- After building, `npm run test:browser` runs a full playthrough in headless Microsoft Edge, then smoke-tests the standalone file. Set the CHANNEL environment variable to chrome for installed Chrome. Screenshots go in test-results.
- Letter shapes and handwriting tolerances are in src/handwriting.ts. Add shapes for any new letters when you add recipient names.
- Tune game rules in src/game.ts. The paper solver in src/paper.ts is quasi-static. It relaxes a triangular mesh during interaction and saves its creases on release. Bending uses second-neighbor distances. The 10% stretch target is a soft limit. Sharp folds can intersect or exceed it locally. Surface coverage is sampled and seam strength is estimated from nearby taped overlaps.
