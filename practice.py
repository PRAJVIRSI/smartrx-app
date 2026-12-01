# practice.py - Day 5 String Manipulation Practice

# Sample raw prescription "sig" text with messy casing and punctuation
raw_sig = " TAKE 1 TABLET ONCE DAILY WITH MEALS."

print("---1.Original Text---")
print(raw_sig)

# 1. Convert to lowercase using .lower()
# This ensures consistency so "Take", "TAKE", and "take" are treated the same way.
lowered_sig = raw_sig.lower()
print("\n--- 2. Lowercase (.lover())---")
print(lowered_sig)

# 2. Replace punctuation using .replace()
# Strips out unwanted periods or commas before parsing.
cleaned_Sig = lowered_sig.replace(".", "")
print("\n--- 2. Remove Punctuation (.replace())---")
print(cleaned_Sig)

# 3. Split into a list of words using .split()
# This breaks the sentence down so you can look at individual terms (like "tablet" or "twice").
words_list = cleaned_Sig.split()
print("\n--- 3. Split into words (.split())---")
print(words_list)
# 4. Loop through to isolate specific tokens
print("\n--- 5. Iterating Through Tokens ---")
for index, word in enumerate(words_list):
    print(f"Index {index}:{word}")