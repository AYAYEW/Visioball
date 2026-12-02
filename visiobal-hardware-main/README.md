# visiobal-hardware
This is the development of the code for the inner hardware of the Visiobal which is a ball with a bunch of sensors that can play audio so visually impaired people can interact and play with it.

<!-- ===== NEW SECTION (sound board) START ===== -->
## Sound board (new)

The app can let the ball play 1 to 4 tones together. Two new commands on the normal command characteristic:

| Command | What it does |
|---|---|
| `MIX:<hz>,<hz>,...` | Play 1 to 4 tones together, each 100 - 2000 Hz. Example: `MIX:262,330,392` |
| `MIXSTOP` | Stop the mix, back to the normal sound |

- `PLAY`, `PAUSE`, `NEXT`, `PREV`, `SONG1`-`SONG5`, `SLEEP` and a disconnect also stop the mix.
- The mix plays even when the normal sound is paused, uses the normal volume and does not react to rolling.
- A sleeping ball ignores `MIX`. A wrong `MIX` command is ignored.

Where the code is:
- `src/SoundBoard.h` and `src/SoundBoard.cpp` - the whole sound board (new files).
- `src/BLEManager.cpp` and `src/AudioManager.cpp` - small hooks, every one marked with `NEW SECTION (sound board)`.
- `host_test/soundboard_host_test.cpp` - test that runs on a PC (not part of the firmware).

Switch it off: set `SOUNDBOARD_ENABLED` to `0` in `src/SoundBoard.h` (or add `build_flags = -DSOUNDBOARD_ENABLED=0` to `platformio.ini`).
The firmware then behaves like before the sound board was added.
<!-- ===== NEW SECTION (sound board) END ===== -->
