# Testing the judges

[Read the results and limits](../docs/judges.md) or [rank the saved verdicts in Python](../examples/README.md#rank-the-homes-in-python). The public comparison uses 13 fictional homes. The later 89-home evaluation is reported separately. Its inputs are unavailable here.

## Check a ranking against your own decisions

From the repository root, try [`stats.py`](stats.py) with Python 3.11 or later. It needs no account or external packages.

```bash
python3 - <<'PYTHON'
from bench.stats import above, share
print(above([91, 70], [70, 34]))
print(share(7, 9))
PYTHON
```

The first list holds scores of homes you would visit, the second those you would skip. Three pairs come out in the right order and one ties. A tie counts half, so the result is 0.875. The second line gives the agreement rate and a 95% confidence interval for seven agreements in nine decisions.

## Find the code behind the demo

| Task | Start with |
|---|---|
| Read the homes and three searches | [examples.py](examples.py) |
| Rebuild the table from saved verdicts | [example_table.py](example_table.py) |
| Prepare two homes for a local site | [example_collect.py](example_collect.py) and [the walkthrough](../docs/hunt.md) |
| See how the demo runs offline | [example-site.mjs](example-site.mjs) and [the map](../examples/README.md#the-photos-and-the-map) |
| Inspect attempts to steer the judge through an ad | [hostile.py](hostile.py) |
| Send inputs and photos to Claude at your expense | [judges.py](judges.py) for saved inputs or [through.py](through.py) for the example pipeline |
