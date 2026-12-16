# Ledge Legends

Build a tiny 3D hero, pick its signature move, put it in a corner of your screen, or send it to a friend as a link.
Plain HTML, CSS and JavaScript. No build step, no server, no accounts.

## Put it online with GitHub Pages

1. Create a new public repository, for example `ledge-legends`.
2. Upload every file in this folder to the top level of the repository and commit.
3. Open **Settings > Pages**, set the source to **Deploy from a branch**, pick `main` and `/ (root)`, then save.
4. After a minute or two the site is at `https://YOUR-USERNAME.github.io/ledge-legends/`.

To try it first, double-click `index.html`.

## Keeping a hero in view

A web page can only draw inside its own tab. **Keep on top** moves your heroes into a small window that stays above every tab and app. It works in Chrome and Edge on a computer, for as long as the Ledge Legends tab stays open.

## Files

| File | What it holds |
| --- | --- |
| `index.html` | Page shell |
| `style.css` | All styling |
| `heroes.js` | The parts list and the 24 heroes. Edit names, bios and colors here |
| `figure.js` | Builds the 3D heroes, their moves and comic effects |
| `app.js` | Pages, lab, dialogs, on-screen heroes, saving and links |
| `three.min.js` | [three.js](https://threejs.org) r149, MIT license |

Saved heroes stay in the browser's local storage. A sent hero, with the name and note, is stored inside the link itself.

The idea and format were inspired by [Corner Crew](https://nevaanmehta.github.io/corner-crew/). The code, heroes and text here are original.
