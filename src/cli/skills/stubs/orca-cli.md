# Orca CLI

This discovery stub loads the version-matched guide from the Orca executable used for this session.

<!-- shared: resolver -->

## Load the version-matched guide before running Orca commands

```text
ORCA skills get orca-cli
```

When the task only drives Orca's embedded browser, load this short guide instead; it names
the full one for the rest:

```text
ORCA skills get orca-cli --reference references/browser-quick.md
```

If the executable rejects that reference, load the guide above.

<!-- shared: no-guessing -->
