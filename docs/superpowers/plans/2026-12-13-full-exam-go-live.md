# Full exam go-live plan

The 65-question form is not in the app. Practice still draws and grades at most 15 questions. Students can use a full exam only after the items below are in the live tree and both deploy paths have succeeded.

## 1. Bank function

Implement Tasks 1–4 in `docs/superpowers/plans/2026-12-13-full-exam-lambda.md`.

- Domain quotas: CLF-C02 is 16, 19, 22, 8. AIF-C01 is 13, 16, 18, 9, 9.
- `form: "full"` draws 65. A drill stays 1–15.
- Grade every id on that draw token, and reject a token longer than 65.
- Store a finished 65-question attempt as a full exam. A short bank that cannot fill 65 is stored as a drill so it cannot count toward readiness.

## 2. Domain tags

Live `BankItem` rows have no domain. Add optional `domainNumber`, then backfill from a reviewed map. Untagged questions may fill empty seats and must stay untagged. Domain counts include tagged rows only.

## 3. Practice page

Add a Full exam choice beside the domain drill.

- Lock 65 questions, 90 minutes, and hidden feedback until submit.
- Leave the domain drill at 3–15 questions, and make that picker filter the draw. Today the picker only changes the attempt label.
- Show a raw percent. Do not show a scaled 100–1000 score or claim a 700.
- Say a strong result here does not mean the student will pass the official exam.

## 4. Readiness

After 10 finished full exams on one track, show the average raw percent of the latest 10 and label it an estimate. Under 10, show the count only. Put weak domains from those exams on the dashboard and on the exam result, with the domains to study named from the missed items.

## 5. Deploy

- Frontend: `scripts/deploy-web.sh` to CloudFront `E122ZDHYHNKFE3`.
- API: the foxtrot sandbox stack `amplify-awscertificationstudyhelper-foxtrot-sandbox-1b01be6813`. `npx ampx sandbox --once --identifier foxtrot` synthesizes and publishes assets, then the Node process runs out of memory. The stack stayed `UPDATE_COMPLETE` on 2026-12-13 after heaps of 8 GB, 12 GB, and 16 GB. Do not call `form: "full"` from the page until a backend deploy finishes. The next attempt should hand the synthesized template to CloudFormation outside that Node process, then read the stack back and require `UPDATE_COMPLETE`.
