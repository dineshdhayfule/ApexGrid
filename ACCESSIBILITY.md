# Accessibility Statement

ApexGrid is committed to making its terminal interface, reports, and documentation usable across diverse environments and assistive technologies.

## Supported Environments & Accessibility Features

- **`NO_COLOR` & Plain-Text Fallback:** Setting `NO_COLOR=1` (or piping output to a non-TTY) disables ANSI escape codes and Rich styling, producing clean plain-text output suitable for screen readers and log parsers.
- **Responsive & Narrow-Terminal Layouts:** Tables automatically truncate wide text columns or switch to stacked key-value record views on narrow terminals so content remains readable without horizontal wrapping distortion.
- **Markdown Reports:** All race, qualifying, and post-race evaluation outputs are saved as standard GitHub-Flavored Markdown (`.md`) and CSV (`.csv`) files, allowing inspection with any screen reader, text editor, or spreadsheet tool.
- **Non-Interactive CLI Subcommands:** Every core workflow (`predict`, `predict-quali`, `evaluate`, `validate`, `collect`, `history`) is available as a direct command-line subcommand in addition to the interactive menu.

## Known Limitations

- Unicode progress bars and emojis in interactive Rich panels may read verbosely on some screen readers when `NO_COLOR` is not set.
- Interactive prompts rely on standard line-buffered `input()` and do not currently provide custom keybinding remapping.

## Reporting Accessibility Barriers

If you encounter an accessibility barrier in the CLI, generated reports, or documentation, please open an issue on GitHub or contact `dineshdhayfule@gmail.com` with details of your terminal, OS, and assistive technology.
