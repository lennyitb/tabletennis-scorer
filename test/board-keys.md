# Scoreboard keyboard regression

On an isolated scoreboard with mock commands, try each row with Enter and Space
separately. Use Tab to reach the button, first at 1–1 and then at 11–8 in game
one of a best of three. Expect one native click and no next-game command.

| Button | Expected result |
| --- | --- |
| Pair phone | Pairing dialog opens |
| New | New match dialog opens |
| Undo | One undo command |

At 10–8, click Undo with the mouse, then press 1 twice. Enter or Space should
start game two. With no button focused at 11–8, either key should do the same.
