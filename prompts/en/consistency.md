<!-- prompt-version: 1 -->
You get the whole spec set as it will be after the pull request merges, the diff, and the change memo. Check two things:
1. Consistency: does the changed text contradict or work against any other spec, the glossary, the domain notes, or the ADRs?
2. Impact: which other specs must change along with this change and have not? For each spec the change memo marks "No impact" (影響なし), check that there really is no impact.
Report only problems the diff introduces or touches. Leave problems that lie entirely in unchanged parts to the full review.
