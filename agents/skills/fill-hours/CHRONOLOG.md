# Chronolog in the browser

There is no API. Use the browser tools, in the user's signed-in session, at `chronologUrl` from the config. Open your own tab and close it when done. If a sign-in page appears, ask the user to sign in.

## Read

The first load in a fresh tab can fail with "Something went wrong" and the error "No active workspace". Reload once.

The page text leaves out empty cells, so it cannot tell you which day a value belongs to. Read the table itself:

```js
JSON.stringify(
  [...document.querySelectorAll("table tr")].map((row) =>
    [...row.children].map(
      (cell) =>
        cell.innerText.replace(/\s+/g, " ").trim() +
        (cell.dataset.disabled ? "[disabled]" : ""),
    ),
  ),
);
```

The first row holds the dates, the last one the day totals. Switch between Week and Month at the top left; the arrows next to the period move back and forward. Check the period label before trusting the dates.

Only rows with hours in the period are shown, so a missing row means nothing is booked. "Add project" at the bottom brings up the rest, see below.

`[disabled]` cells are in the future or outside the segment's dates. Ask the user for another row instead of looking for a way around it.

## Write

Week view has the largest cells. Take a screenshot first and after anything that can shift the rows, such as adding a project.

1. Click the cell. For a cell that has a value, press select-all.
2. Type the new total for that day, such as `2h15m`. It replaces the old value, it does not add to it.
3. Press Enter and wait two seconds.

An empty value or `0` deletes the entry. A toast in the corner means the save failed.

### Add a row

1. Click "Add project" and type the project name.
2. Take a screenshot. The list ends with `Create project "<name>"`, which makes a new project for the whole workspace. Never pick it. When nothing matches, Enter lands on it, so click the existing project instead of pressing Enter.
3. Take another screenshot before typing hours. Rows are sorted, so the new one lands in between and moves the others. A project with several segments adds a row for each.

A row without hours is gone after a reload, so fill it right away.

### Check

After a day's cells, reload and read the table again. Only the reloaded values count as saved.
