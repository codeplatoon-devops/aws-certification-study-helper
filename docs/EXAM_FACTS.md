# Official exam facts

Study aid only. This is not official AWS exam content. Practice scores in this app are not grades and are not an official AWS scaled score.

## Where students see this

The full explainer lives on **Practice**, next to cert track and full-exam setup. That is where students already choose CLF-C02 or AIF-C01 and start a 65-question practice exam.

**About** repeats the same explainer so a student can read the official breakdown without starting a test. Progress already says practice percents are not an official AWS score; it links to Practice rather than copying the tables.

## What the student UI shows

For the selected cert:

- Exam code
- Official question counts when AWS publishes them
- Domain names and scored-content weights from the public exam guide
- How this app’s 65-question full practice exam maps those weights
- Official scoring facts that appear on AWS pages: scaled score range, passing score, and unscored questions

AWS publishes domain weights as a percent of scored content. It does not publish an official question count for each domain. The per-domain counts in this app are this app’s mapping of those weights onto 65 practice items. They are not official AWS seat counts.

If a fact is not on an official AWS page, the UI omits it.

## Sources

Official URLs, titles, and `lastVerified` live in [`shared/examFacts.ts`](../shared/examFacts.ts). Domain titles and weights stay in [`shared/domains.ts`](../shared/domains.ts). The student UI links the live AWS pages.

Allowed hosts: `https://docs.aws.amazon.com/` and `https://aws.amazon.com/` only. Do not point these entries at blogs, mirrors, or unofficial prep sites.

## How to refresh from AWS

1. Open each `url` in `shared/examFacts.ts`.
2. On the CLF-C02 and AIF-C01 exam guides, confirm domain names, scored-content weights, scored and unscored question counts, scaled score range, and passing score.
3. On the Cloud Practitioner and AI Practitioner certification pages, confirm the published exam format question count and duration.
4. On [After Testing](https://aws.amazon.com/certification/policies/after-testing/), confirm that foundational exams use a scaled passing score of 700 and that scores are scaled rather than raw percents.
5. If a weight or title changed, update `shared/domains.ts` and the matching facts in `shared/examFacts.ts`. If a URL moved, update `url` and keep the old address in `previousUrls`.
6. Set `lastVerified` to the date you checked the live pages.
7. Run `npm test` and `npm run ci`. Commit the source file and any domain-weight change together.

Do not scrape unofficial question sites. Do not invent a passing score, question count, or per-domain seat count that AWS did not publish.
