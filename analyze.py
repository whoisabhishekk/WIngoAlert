import urllib.request, json, collections

categories = ['P', 'S', 'B', 'E']
all_data = {}

for cat in categories:
    url = f'https://cooe02.in/win/next_period_info_noauth?category={cat}&saas_id=1'
    req = urllib.request.Request(url, headers={'User-Agent': 'Mozilla/5.0'})
    with urllib.request.urlopen(req) as r:
        data = json.loads(r.read())
        all_data[cat] = data
        print(f'Category {cat}: {len(data["periods"])} periods, next={data["next_period"]}')

with open('wingo_raw.json', 'w') as f:
    json.dump(all_data, f, indent=2)

print('\n========== PARITY DEEP ANALYSIS ==========')
periods = all_data['P']['periods']
prices = [p['price'] for p in periods]
diffs = [prices[i+1] - prices[i] for i in range(len(prices)-1)]
last_digits = [p['price'] % 10 for p in periods]
colors = []
for d in last_digits:
    if d in [1,3,7,9]: colors.append('GREEN')
    elif d == 5: colors.append('VIO_GRN')
    elif d == 0: colors.append('VIO_RED')
    else: colors.append('RED')

print(f'Price range: {min(prices)} to {max(prices)}')
print(f'Diff range: min={min(diffs)}, max={max(diffs)}')
print(f'Unique diffs: {sorted(set(diffs))}')
print(f'\nLast 20 numbers: {last_digits[-20:]}')
print(f'Last 20 colors: {colors[-20:]}')

# Count distribution
digit_counts = collections.Counter(last_digits)
print('\nDigit distribution:')
for d in range(10):
    c = digit_counts.get(d, 0)
    bar = '#' * c
    col = 'GREEN' if d in [1,3,7,9] else ('VIO+GRN' if d==5 else ('VIO+RED' if d==0 else 'RED'))
    print(f'  {d} ({col:7s}): {c:3d} | {bar}')

# Color distribution
color_counts = collections.Counter(colors)
total = len(colors)
print('\nColor distribution:')
for col, cnt in color_counts.most_common():
    print(f'  {col:10s}: {cnt} ({cnt/total*100:.1f}%)')

# Transition matrix - digit to digit
trans = {}
for i in range(len(last_digits)-1):
    c, n = last_digits[i], last_digits[i+1]
    trans.setdefault(c, {})
    trans[c][n] = trans[c].get(n, 0) + 1

print('\n===  DIGIT TRANSITION MATRIX ===')
for d in range(10):
    if d in trans:
        tot = sum(trans[d].values())
        probs = {k: round(v/tot*100) for k,v in sorted(trans[d].items())}
        col = 'GREEN' if d in [1,3,7,9] else ('V+G' if d==5 else ('V+R' if d==0 else 'RED'))
        print(f'  {d} ({col:5s}): {probs}  [n={tot}]')

# Color-level transition matrix
color_trans = {}
for i in range(len(colors)-1):
    c, n = colors[i], colors[i+1]
    color_trans.setdefault(c, {})
    color_trans[c][n] = color_trans[c].get(n, 0) + 1

print('\n=== COLOR TRANSITION MATRIX ===')
for col in ['GREEN', 'RED', 'VIO_GRN', 'VIO_RED']:
    if col in color_trans:
        tot = sum(color_trans[col].values())
        probs = {k: f'{round(v/tot*100)}%' for k,v in sorted(color_trans[col].items(), key=lambda x: -x[1])}
        print(f'  After {col:10s}: {probs}  [n={tot}]')

# Streak analysis
print('\n=== STREAK ANALYSIS ===')
streaks = []
curr_streak = 1
curr_color = colors[0]
for i in range(1, len(colors)):
    if colors[i] == curr_color:
        curr_streak += 1
    else:
        streaks.append((curr_color, curr_streak))
        curr_color = colors[i]
        curr_streak = 1
streaks.append((curr_color, curr_streak))

streak_after = {}
for i in range(len(streaks)-1):
    col, length = streaks[i]
    nxt = streaks[i+1][0]
    key = f'{col}_streak_{min(length,5)}+'
    streak_after.setdefault(key, {})
    streak_after[key][nxt] = streak_after[key].get(nxt, 0) + 1

for key, nexts in sorted(streak_after.items()):
    tot = sum(nexts.values())
    probs = {k: f'{round(v/tot*100)}%' for k,v in sorted(nexts.items(), key=lambda x: -x[1])}
    print(f'  {key}: -> {probs}')

# Diff modular analysis
print('\n=== PRICE DIFF MOD 10 ANALYSIS ===')
diff_mods = [d % 10 for d in diffs]
mod_counts = collections.Counter(diff_mods)
for m in range(10):
    print(f'  diff%10 == {m}: {mod_counts.get(m,0)} times')

print('\n=== LAST DIFF vs NEXT DIGIT ===')
diff_to_next = {}
for i in range(len(diffs)-1):
    d = diffs[i]
    nxt_digit = last_digits[i+2]
    diff_to_next.setdefault(d, [])
    diff_to_next[d].append(nxt_digit)

top_diffs = sorted(diff_to_next.keys(), key=lambda x: -len(diff_to_next[x]))[:10]
for d in top_diffs:
    digits = diff_to_next[d]
    cnt = collections.Counter(digits)
    print(f'  After diff={d:+4d} ({len(digits)}x): {dict(cnt.most_common(5))}')
