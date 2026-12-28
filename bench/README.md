# Testing the judges

I give [`stats.py`](stats.py) two lists of scores, one for homes I would visit and one for the rest. It tells me how often a home in the first list scores higher than one in the second. A tie counts half. With repeated scores and tiers for each home, it measures how much they vary.

I count how often the judges agree with me. I give `share` that count and the total. It gives me the percentage and a 95% confidence interval. The module reads no files.
