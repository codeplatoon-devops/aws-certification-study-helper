# Copyright & approved material use

AWS Certification Study Helper is a **Code Platoon / AICO cohort study aid**. It is not a publisher, bookstore, or content redistribution service.

## Allowed

- Instructor-authored Foxtrot / AICO notes and decks the contributor is authorized to share.
- Validated practice items from Code Platoon instructor resources after currency audit.
- Contributor CSVs under [`question-banks/CONTRIBUTING.md`](./question-banks/CONTRIBUTING.md) with a clear license note.
- Official AWS documentation and exam guides used within AWS terms for educational study (link/cite; do not pirate Skill Builder paid packs).

## Not allowed

- Commercial exam-dump banks or scraped paywalled prep without written permission.
- Sharing another cohort’s private materials outside authorized students.
- Committing secrets, Syncfusion keys, or Amplify outputs with credentials.

## Foxtrot class RAG corpus (2026-12-21)

The product owner asked to finish class-materials retrieval for the Foxtrot class tonight. This study aid may index:

- Official AWS documentation snapshots used under AWS terms for educational study.
- Facts in [`shared/officialKnowledge.json`](./shared/officialKnowledge.json).
- Student lesson markdown from [`CodePlatoon/aico`](https://github.com/CodePlatoon/aico) Week 05 (CLF-C02) and Week 06 (AIF-C01), pinned to a `main` SHA, as instructor-authored AICO notes the contributor is authorized to share with this cohort.

Keep these out of the corpus: answer keys, keyed quizzes and CSVs, practice-exam labs, Skill Builder labs, instructor labs, challenge solutions, and the rest of the AICO engineering modules. Lesson bodies stay in gitignored `study-materials/` and `course-context/`. Do not commit copyrighted lesson text.

## Foxtrot weekly curriculum quiz (2026-12-29)

The product owner authorized storing AICO curriculum in AWS and sending it to Amazon Bedrock to draft weekly quizzes that evaluate student understanding. These quizzes are not official grades.

Foxtrot quizzes start at Week 7. Weeks 1–6 are for the next cohort. Weeks 05 and 06 remain in the tutor corpus as above.

Keep these out of quiz generation: answer keys, keyed quizzes and CSVs, instructor-only files, and challenge solutions. Uploaded lesson files stay in the private study-materials bucket under `weekly-quiz-curriculum/`. Do not commit copyrighted lesson text.

## Provenance

Upstream bank candidates:

- https://github.com/codeplatoon-devops/aico-instructor-resources/tree/main/resources/ccp-questions
- https://github.com/codeplatoon-devops/aico-instructor-resources/tree/main/resources/aip-questions

The currency audit is recorded in [`question-banks/VALIDATION.md`](./question-banks/VALIDATION.md). Practice draws only items marked `valid`. The upstream CSV files stay out of that draw.

## Disclaimer

This app is a study aid only. It is not affiliated with Amazon Web Services certification delivery and does not replace official training or the exam.
