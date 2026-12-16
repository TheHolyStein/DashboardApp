# Decider

Decision tools whose result every screen shows at once: dice (`NdM`, `NdM+K`, `NdM-K`, `dM`; 1-20 dice, 2-1000 sides), coin flip, saved pick lists (one random option) and fair rotation lists (nobody gets a second turn until everyone had one; the detail shows who had a turn).

- Tile: the latest result, quick buttons d6, coin and one list (see setting) (edit level only).
- Detail: all tools, list editor, the last 10 results with who rolled and when.
- Randomness is server-side (`node:crypto`). Rolling and picking need edit level; viewers only see results.
- The animation lasts 500 ms and is off with reduced motion.
- Setting `quickList`: name of the list or rotation the tile button uses (empty or unknown = first list of any kind).
