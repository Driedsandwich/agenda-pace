# Agenda Pace

An Even Hub app for Even G2 smart glasses. Agenda Pace keeps a meeting, a talk or a morning routine on schedule: it shows the current item, the time left for it, and whether you are ahead of or behind the planned finish time. When you fall behind, it adjusts the minutes of the remaining items so they fit the planned finish time.

![Running view](docs/img/run.png)

![Behind: the remaining items are rebalanced](docs/img/behind.png)

## On the glasses

- **Tap** a plan to start it. While it runs, **tap** to close the current item and move to the next one.
- **Scroll** to see the remaining items with their (rebalanced) minutes.
- **Double-tap** opens the system exit confirmation.
- The bottom line reads `On time` or `2 min ahead` with the planned finish, or `3 min behind · est. 10:54` with the new estimated finish, and ends with what a tap does: `tap: next` (or `tap: finish` on the last item).

## On the phone

Add, edit or delete plans (title, optional end-by time, items with minutes). Three starter plans are included: Meeting 30 min, Talk 15 min and Morning (ends by 08:15). Turn on **Big timer view** to show a single large countdown on the glasses instead of the agenda list.

## Privacy

Agenda Pace makes no network requests and collects no information. See the [privacy policy](https://driedsandwich.github.io/agenda-pace/privacy.html).

## Build

```sh
npm ci --ignore-scripts
npm test
npm run build
```

Built with `@evenrealities/even_hub_sdk` 0.0.16.
