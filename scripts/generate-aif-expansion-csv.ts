/**
 * Emit reviewed AIF Domain 1–3 expansion CSV into question-banks/incoming/.
 * Run: node --experimental-strip-types scripts/generate-aif-expansion-csv.ts
 */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

type Row = {
  domain: number
  stem: string
  correct: string[]
  wrong: string[]
  explanation: string
  tags: string[]
  choose?: 2 | 3
}

function escCell(value: string): string {
  if (/[",\n\r]/.test(value)) {
    return `"${value.replace(/"/g, '""')}"`
  }
  return value
}

function jsonArr(values: string[]): string {
  return JSON.stringify(values)
}

const rows: Row[] = [
  // Domain 1 — Fundamentals of AI and ML (15)
  {
    domain: 1,
    stem: 'Which statement best describes artificial intelligence (AI) on AWS?',
    correct: ['Software that can perform tasks that typically require human intelligence, such as understanding language or recognizing patterns.'],
    wrong: [
      'A single prebuilt model that always returns the same output for every prompt.',
      'Hardware that replaces all CPU and GPU instances in a Region.',
      'A certification that guarantees a model is free of bias.',
    ],
    explanation:
      'Artificial intelligence is software that performs perception, reasoning, or language tasks that historically needed human judgment. AWS provides services and frameworks to build such systems; it is not a single model, hardware swap, or bias-free guarantee.',
    tags: ['ai-fundamentals'],
  },
  {
    domain: 1,
    stem: 'Which AWS service is primarily used to label human-reviewed training datasets for custom machine learning?',
    correct: ['Amazon SageMaker AI Ground Truth.'],
    wrong: ['Amazon Macie.', 'AWS Artifact.', 'Amazon CloudWatch.'],
    explanation:
      'SageMaker AI Ground Truth helps teams create labeled datasets for supervised learning. Macie discovers sensitive data, Artifact provides compliance reports, and CloudWatch monitors metrics.',
    tags: ['sagemaker-ai', 'data-labeling'],
  },
  {
    domain: 1,
    stem: 'What is the main difference between supervised and unsupervised learning?',
    correct: ['Supervised learning trains on labeled examples with known outcomes; unsupervised learning finds structure in data without labeled outcomes.'],
    wrong: [
      'Supervised learning only runs in the cloud; unsupervised learning only runs on premises.',
      'Supervised learning never uses neural networks; unsupervised learning always does.',
      'Supervised learning is only for images; unsupervised learning is only for text.',
    ],
    explanation:
      'Supervised methods learn input-to-label mappings (classification, regression). Unsupervised methods cluster or reduce dimensionality without target labels.',
    tags: ['ml-fundamentals'],
  },
  {
    domain: 1,
    stem: 'Which metrics are commonly used to evaluate a binary classification model? (Choose TWO)',
    correct: ['Precision and recall.', 'F1 score.'],
    wrong: ['Root mean squared error (RMSE) alone for class labels.', 'S3 request latency.'],
    explanation:
      'Precision/recall and F1 summarize trade-offs on positive predictions for classification. RMSE is typical for regression, not class labels; S3 latency is infrastructure, not model quality.',
    tags: ['evaluation', 'classification'],
    choose: 2,
  },
  {
    domain: 1,
    stem: 'In the machine learning lifecycle, what is the purpose of splitting data into training and validation sets?',
    correct: ['To estimate how well the model generalizes to data it was not trained on.'],
    wrong: [
      'To encrypt data at rest in Amazon S3.',
      'To reduce the monthly AWS bill automatically.',
      'To eliminate the need for any human review.',
    ],
    explanation:
      'Holdout validation checks overfitting before deployment. Encryption and cost are separate concerns; human review remains important for high-risk use cases.',
    tags: ['ml-lifecycle'],
  },
  {
    domain: 1,
    stem: 'Which Amazon SageMaker AI feature stores versioned model packages and their approval status?',
    correct: ['Amazon SageMaker AI Model Registry.'],
    wrong: ['AWS KMS.', 'Amazon Route 53.', 'AWS CloudFormation.'],
    explanation:
      'Model Registry tracks model versions and deployment approval workflows. KMS manages keys, Route 53 is DNS, and CloudFormation is infrastructure as code.',
    tags: ['sagemaker-ai', 'mlops'],
  },
  {
    domain: 1,
    stem: 'Which type of learning updates a model continuously as new labeled data arrives in production?',
    correct: ['Online learning (incremental updates).'],
    wrong: ['Batch-only training with no retrains.', 'Unsupervised clustering without labels.', 'Static rule engines only.'],
    explanation:
      'Online/incremental learning adapts to drift as new labeled examples arrive. Pure batch or rule-only systems do not continuously learn from new labels.',
    tags: ['ml-lifecycle'],
  },
  {
    domain: 1,
    stem: 'Which AWS services help ingest and prepare tabular training data at scale? (Choose TWO)',
    correct: ['AWS Glue.', 'Amazon SageMaker AI Data Wrangler.'],
    wrong: ['Amazon Polly.', 'AWS WAF.'],
    explanation:
      'Glue and Data Wrangler support ETL and visual data preparation for ML. Polly is text-to-speech; WAF protects web applications.',
    tags: ['data-prep', 'sagemaker-ai'],
    choose: 2,
  },
  {
    domain: 1,
    stem: 'What is a typical use case for Amazon Rekognition?',
    correct: ['Detecting objects, faces, or unsafe content in images and videos.'],
    wrong: [
      'Training arbitrary large language models from scratch without data.',
      'Hosting relational databases for ERP systems.',
      'Managing IAM users and groups.',
    ],
    explanation:
      'Rekognition provides prebuilt computer vision APIs. LLM training from scratch and IAM/DB hosting use other services.',
    tags: ['rekognition', 'computer-vision'],
  },
  {
    domain: 1,
    stem: 'Which statement about overfitting is correct?',
    correct: ['The model memorizes training noise and performs poorly on new data.'],
    wrong: [
      'The model always has the lowest training loss and the best validation performance.',
      'The model cannot be evaluated on a validation set.',
      'Overfitting only happens with linear regression.',
    ],
    explanation:
      'Overfitting means high training accuracy but poor generalization. Validation sets expose this gap; it can occur with complex models, not only linear ones.',
    tags: ['ml-fundamentals'],
  },
  {
    domain: 1,
    stem: 'Which Amazon Comprehend capability supports identifying the language of customer feedback text?',
    correct: ['Built-in language detection.'],
    wrong: ['Automatic EC2 instance scaling.', 'VPC peering configuration.', 'S3 Object Lock enforcement.'],
    explanation:
      'Comprehend NLP APIs include language detection and entity/sentiment analysis. The distractors are infrastructure or storage controls.',
    tags: ['comprehend', 'nlp'],
  },
  {
    domain: 1,
    stem: 'A team needs a fully managed service to build, train, and deploy custom ML models without managing servers. Which service should they use?',
    correct: ['Amazon SageMaker AI.'],
    wrong: ['Amazon EC2 only, with no ML tooling.', 'AWS IAM Access Analyzer.', 'Amazon CloudFront.'],
    explanation:
      'SageMaker AI is the managed ML platform for the full model lifecycle. EC2 alone lacks integrated training pipelines; IAM Access Analyzer and CloudFront serve other purposes.',
    tags: ['sagemaker-ai'],
  },
  {
    domain: 1,
    stem: 'What is a primary benefit of using managed AI services instead of building models entirely from scratch?',
    correct: ['Faster time to value by using pretrained capabilities and managed infrastructure.'],
    wrong: [
      'Eliminates all need for data governance.',
      'Guarantees zero inference cost at any scale.',
      'Removes requirements for monitoring production behavior.',
    ],
    explanation:
      'Managed services accelerate delivery with pretrained models and ops abstractions. Governance, cost, and monitoring remain customer responsibilities.',
    tags: ['ai-fundamentals'],
  },
  {
    domain: 1,
    stem: 'Which Amazon Textract feature helps convert scanned forms into structured key-value pairs?',
    correct: ['Analyze Document (forms and tables).'],
    wrong: ['Text-to-speech synthesis.', 'Face liveness detection.', 'Time-series forecasting.'],
    explanation:
      'Textract extracts text, forms, and tables from documents. Polly, liveness, and forecasting are separate AI services.',
    tags: ['textract'],
  },
  {
    domain: 1,
    stem: 'Which practices reduce label noise before training a custom classifier? (Choose TWO)',
    correct: ['Use clear labeling guidelines and inter-annotator agreement checks.', 'Audit a sample of labels before large-scale training.'],
    wrong: ['Disable all logging to hide mistakes.', 'Train on unlabeled data only for supervised tasks.'],
    explanation:
      'Guidelines and audits improve label quality for supervised learning. Hiding logs or skipping labels breaks supervised training.',
    tags: ['data-labeling', 'ml-lifecycle'],
    choose: 2,
  },
]

// Append Domain 2 and 3 in follow-up patch to keep generator maintainable — filled below in same file
const domain2: Row[] = [
  {
    domain: 2,
    stem: 'What distinguishes a foundation model from a traditional narrow ML model?',
    correct: ['It is trained on broad data and can be adapted to many downstream tasks with prompts or fine-tuning.'],
    wrong: [
      'It can only classify a single fixed set of ten labels.',
      'It never uses GPUs during inference.',
      'It is always open weights with no license restrictions.',
    ],
    explanation:
      'Foundation models generalize across tasks via scale and pretraining. They can still use GPUs and may be proprietary; narrow models target one task.',
    tags: ['genai', 'foundation-models'],
  },
  {
    domain: 2,
    stem: 'Which Amazon Bedrock feature lets you compare outputs from multiple foundation models in one place?',
    correct: ['Model evaluation and playground comparisons in the Amazon Bedrock console.'],
    wrong: ['Amazon S3 Glacier Instant Retrieval.', 'AWS Direct Connect MACsec.', 'Amazon Route 53 Resolver.'],
    explanation:
      'Bedrock console tools help compare models for a use case. The other services are storage, networking, and DNS.',
    tags: ['bedrock', 'genai'],
  },
  {
    domain: 2,
    stem: 'What is a token in the context of large language models (LLMs)?',
    correct: ['A chunk of text the model reads or generates, often a word piece, that affects context length and cost.'],
    wrong: [
      'An IAM security token that expires in one hour.',
      'A physical GPU on an EC2 host.',
      'A JSON Web Key used only by Amazon Cognito.',
    ],
    explanation:
      'LLM tokens are text units for inference billing and context windows. IAM and Cognito tokens are unrelated security artifacts.',
    tags: ['genai', 'llm'],
  },
  {
    domain: 2,
    stem: 'Which techniques can reduce hallucinations in generative applications? (Choose TWO)',
    correct: ['Ground responses with retrieval from trusted documents.', 'Add Amazon Bedrock Guardrails for topic and content filters.'],
    wrong: ['Disable all source citations to speed answers.', 'Raise the temperature to maximum for every prompt.'],
    explanation:
      'Retrieval augmented generation (RAG) and guardrails constrain outputs. High temperature and hiding sources tend to increase variability and unsupported claims.',
    tags: ['genai', 'guardrails', 'rag'],
    choose: 2,
  },
  {
    domain: 2,
    stem: 'What does temperature control in text generation typically affect?',
    correct: ['Randomness of the next-token sampling; higher values produce more varied outputs.'],
    wrong: ['The physical temperature of GPU hardware.', 'S3 storage class transitions.', 'KMS key rotation schedule.'],
    explanation:
      'Temperature is a sampling hyperparameter for creativity versus determinism. It does not change hardware thermals or storage/KMS policies.',
    tags: ['genai', 'inference'],
  },
  {
    domain: 2,
    stem: 'Which AWS experience lets builders prototype generative AI apps with prompts and foundation models with minimal code?',
    correct: ['PartyRock (built on Amazon Bedrock).'],
    wrong: ['AWS Control Tower landing zones.', 'AWS Organizations consolidated billing only.', 'Amazon Inspector EC2 vulnerability scans only.'],
    explanation:
      'PartyRock is a hands-on Bedrock playground for experimenting with generative workflows. Control Tower and Organizations govern accounts; Inspector scans workloads for vulnerabilities.',
    tags: ['partyrock', 'bedrock'],
  },
  {
    domain: 2,
    stem: 'What is prompt engineering?',
    correct: ['Designing instructions and examples so a generative model produces useful, safe outputs for a task.'],
    wrong: [
      'Rewriting IAM policies for least privilege.',
      'Compressing objects in S3 Intelligent-Tiering.',
      'Configuring cross-Region VPC peering.',
    ],
    explanation:
      'Prompt engineering shapes model behavior through instructions and context. IAM, S3 tiering, and VPC peering are unrelated infrastructure tasks.',
    tags: ['prompting', 'genai'],
  },
  {
    domain: 2,
    stem: 'Which Amazon Bedrock components help connect models to private enterprise data for retrieval? (Choose TWO)',
    correct: ['Knowledge Bases for Amazon Bedrock.', 'Amazon OpenSearch Serverless as a vector store.'],
    wrong: ['Amazon EC2 Instance Connect Endpoint only.', 'AWS Budgets cost anomaly detection only.'],
    explanation:
      'Knowledge Bases orchestrate embeddings and retrieval; OpenSearch Serverless can store vectors. EC2 endpoints and Budgets do not provide RAG data planes.',
    tags: ['bedrock', 'knowledge-bases', 'rag'],
    choose: 2,
  },
  {
    domain: 2,
    stem: 'What is model distillation in generative AI?',
    correct: ['Training a smaller student model to mimic a larger teacher model to reduce latency and cost.'],
    wrong: [
      'Deleting all training data to meet retention policy.',
      'Turning off logging in Amazon CloudWatch.',
      'Migrating EC2 instances to Graviton without ML changes.',
    ],
    explanation:
      'Distillation compresses capability into smaller models. Data deletion, logging, and CPU architecture changes are separate operational concerns.',
    tags: ['genai', 'optimization'],
  },
  {
    domain: 2,
    stem: 'Which statement about fine-tuning a foundation model is accurate?',
    correct: ['You adapt a pretrained model on task-specific labeled data to improve performance for that domain.'],
    wrong: [
      'Fine-tuning always eliminates the need for prompts.',
      'Fine-tuning is identical to unsupervised clustering.',
      'Fine-tuning is not supported on Amazon Bedrock.',
    ],
    explanation:
      'Fine-tuning specializes models with labeled examples; prompts may still be needed. Bedrock supports customization options; clustering is unsupervised.',
    tags: ['genai', 'bedrock', 'fine-tuning'],
  },
  {
    domain: 2,
    stem: 'What is the role of embeddings in generative AI retrieval workflows?',
    correct: ['They represent text as vectors so semantically similar content can be found via nearest-neighbor search.'],
    wrong: [
      'They encrypt prompts with AWS KMS automatically.',
      'They replace IAM roles for Bedrock API calls.',
      'They are physical GPU memory chips on inference hosts.',
    ],
    explanation:
      'Embeddings enable semantic search for RAG. KMS, IAM, and hardware components serve security and compute, not semantic similarity.',
    tags: ['embeddings', 'rag'],
  },
  {
    domain: 2,
    stem: 'Which Amazon Titan model family member is commonly used to generate text embeddings on AWS?',
    correct: ['Amazon Titan Text Embeddings.'],
    wrong: ['Amazon Titan Image Generator for photo tagging.', 'Amazon Titan Express for batch ETL only.', 'AWS IAM Identity Center as an embedding API.'],
    explanation:
      'Titan Text Embeddings produces vectors for search and RAG. The distractors are fabricated non-products.',
    tags: ['titan', 'embeddings', 'bedrock'],
  },
  {
    domain: 2,
    stem: 'Why might a team choose a smaller context window model for a chatbot?',
    correct: ['Lower cost and latency when prompts and retrieved passages are short.'],
    wrong: [
      'Smaller context windows always produce more factual answers.',
      'Context window size has no effect on input token charges.',
      'Smaller context forces the model to ignore all safety filters.',
    ],
    explanation:
      'Context limits trade off capacity versus price/latency. They do not automatically improve factuality or disable safety features.',
    tags: ['genai', 'inference'],
  },
  {
    domain: 2,
    stem: 'Which capabilities are associated with multimodal foundation models? (Choose TWO)',
    correct: ['Accepting image and text inputs in one request.', 'Generating captions or answers about visual content.'],
    wrong: ['Only processing CSV batch files offline.', 'Managing AWS Organizations accounts.'],
    explanation:
      'Multimodal models fuse vision and language. CSV batch ETL and Organizations administration are not multimodal model features.',
    tags: ['genai', 'multimodal'],
    choose: 2,
  },
  {
    domain: 2,
    stem: 'Which capability best distinguishes generative AI from most discriminative machine learning models?',
    correct: ['It can synthesize new content such as text or images from prompts or multimodal inputs.'],
    wrong: [
      'It can only output a single numeric score with no natural language.',
      'It never uses transformer-based architectures.',
      'It requires every prediction to match a fixed lookup table.',
    ],
    explanation:
      'Generative models produce novel outputs (text, images, code) conditioned on inputs. Discriminative models typically classify or score; transformers and learned weights are common in both.',
    tags: ['genai', 'foundation-models'],
  },
  {
    domain: 2,
    stem: 'Which Amazon Bedrock feature helps orchestrate multi-step tasks with tools and APIs?',
    correct: ['Agents for Amazon Bedrock.'],
    wrong: ['AWS Service Catalog portfolios.', 'Amazon MQ brokers.', 'AWS Certificate Manager private CA only.'],
    explanation:
      'Bedrock Agents plan actions and call tools. Service Catalog, MQ, and ACM serve provisioning, messaging, and certificates.',
    tags: ['bedrock', 'agents'],
  },
  {
    domain: 2,
    stem: 'What does "zero-shot" prompting mean?',
    correct: ['The model performs a task from instructions alone without task-specific labeled examples in the prompt.'],
    wrong: [
      'The model is trained with zero GPUs.',
      'The customer sends zero tokens to the model.',
      'The model never accesses external knowledge.',
    ],
    explanation:
      'Zero-shot relies on instructions without in-prompt examples (unlike few-shot). It does not imply zero hardware or tokens.',
    tags: ['prompting', 'genai'],
  },
  {
    domain: 2,
    stem: 'Which factors increase generative inference cost on Amazon Bedrock? (Choose THREE)',
    correct: [
      'Higher input and output token counts.',
      'Using larger or more capable models.',
      'Higher request volume without caching or batching.',
    ],
    wrong: ['Enabling VPC flow logs in a unrelated VPC.', 'Rotating IAM access keys monthly.'],
    explanation:
      'Token volume, model size, and traffic drive Bedrock charges. VPC flow logs and key rotation are operational practices, not direct generative pricing levers.',
    tags: ['bedrock', 'cost'],
    choose: 3,
  },
  {
    domain: 2,
    stem: 'What is the purpose of a system prompt in a generative application?',
    correct: ['To set persistent behavior, tone, and safety expectations before user messages.'],
    wrong: [
      'To store encrypted user passwords.',
      'To configure Auto Scaling groups for EC2.',
      'To replace Amazon CloudTrail logging.',
    ],
    explanation:
      'System prompts steer model behavior across a session. They do not manage credentials, compute scaling, or audit logging.',
    tags: ['prompting', 'genai'],
  },
  {
    domain: 2,
    stem: 'Which service lets employees use generative AI with enterprise data access policies in chat experiences?',
    correct: ['Amazon Q Business.'],
    wrong: ['AWS Snowcone device shipping.', 'Amazon GameLift fleet management.', 'AWS Artifact compliance download.'],
    explanation:
      'Amazon Q Business connects authorized enterprise content to conversational assistants. Snowcone, GameLift, and Artifact serve edge hardware, game hosting, and compliance artifacts.',
    tags: ['amazon-q', 'genai'],
  },
  {
    domain: 2,
    stem: 'What does top-p (nucleus) sampling control during text generation?',
    correct: ['It limits next-token choices to the smallest set whose cumulative probability exceeds a threshold p, balancing diversity and coherence.'],
    wrong: [
      'The maximum S3 object size for prompt uploads.',
      'The number of IAM roles attached to a Bedrock agent.',
      'Whether Amazon VPC flow logs are enabled.',
    ],
    explanation:
      'Top-p sampling adjusts how many likely tokens are considered at each step. S3 limits, IAM role counts, and VPC flow logs are unrelated inference parameters.',
    tags: ['genai', 'inference'],
  },
  {
    domain: 2,
    stem: 'What is retrieval-augmented generation (RAG)?',
    correct: ['Fetching relevant documents at query time and including them in the prompt so answers stay grounded in sources.'],
    wrong: [
      'Training a model from scratch on the entire public internet weekly.',
      'Storing models only on local laptops without AWS.',
      'Using regex-only search with no embeddings.',
    ],
    explanation:
      'RAG augments prompts with retrieved context. Full retraining, offline-only deployment, or regex alone are not RAG.',
    tags: ['rag', 'genai'],
  },
  {
    domain: 2,
    stem: 'Which statement about open-weight versus proprietary foundation models is most accurate?',
    correct: ['Open-weight models publish parameters for self-hosting study; proprietary models are accessed via managed APIs with license terms.'],
    wrong: [
      'Open-weight models never require a license.',
      'Proprietary models cannot be used on AWS.',
      'Open-weight models cannot be fine-tuned.',
    ],
    explanation:
      'Open weights enable inspection and self-hosting under their licenses. AWS Bedrock offers proprietary and open models under respective terms.',
    tags: ['foundation-models', 'genai'],
  },
  {
    domain: 2,
    stem: 'What is a common reason to use batch inference instead of real-time inference for generative workloads?',
    correct: ['Process large offline datasets with better throughput and often lower per-record cost.'],
    wrong: [
      'Batch inference is required for chatbots with sub-second latency.',
      'Batch inference disables all model safety features.',
      'Batch inference stores results only in IAM policies.',
    ],
    explanation:
      'Batch jobs optimize bulk scoring latency-insensitive work. Interactive chat needs real-time paths; safety and storage are configured separately.',
    tags: ['inference', 'genai'],
  },
  {
    domain: 2,
    stem: 'Which statements describe characteristics of transformer-based large language models? (Choose TWO)',
    correct: ['They use self-attention to relate tokens across long contexts.', 'They are pretrained on large corpora and adapted with prompts or fine-tuning.'],
    wrong: ['They require every task to be hard-coded as fixed SQL queries.', 'They can only run on a single CPU core with no parallelism.'],
    explanation:
      'Transformers capture long-range dependencies via attention and benefit from large-scale pretraining. They are not limited to SQL rules or single-core execution.',
    tags: ['genai', 'llm', 'transformers'],
    choose: 2,
  },
]

const domain3: Row[] = [
  {
    domain: 3,
    stem: 'A company wants responses grounded in internal PDFs without full model fine-tuning. What is the best first approach on AWS?',
    correct: ['Use Knowledge Bases for Amazon Bedrock with embeddings and retrieval.'],
    wrong: [
      'Train a new foundation model from scratch on one PDF.',
      'Store PDFs in IAM policy JSON documents.',
      'Disable encryption on the S3 bucket hosting PDFs.',
    ],
    explanation:
      'Knowledge Bases combine embeddings, vector search, and prompting for grounded answers. Full pretraining is costly; IAM and disabling encryption are incorrect patterns.',
    tags: ['knowledge-bases', 'rag'],
  },
  {
    domain: 3,
    stem: 'Which Amazon Bedrock API pattern lets an application invoke a specific foundation model with a user prompt?',
    correct: ['Use the Bedrock runtime Converse or InvokeModel API with the chosen model ID.'],
    wrong: [
      'Call Amazon RDS directly with SQL SELECT prompts.',
      'Attach models as EBS volumes to EC2.',
      'Publish prompts to an SNS topic without a consumer.',
    ],
    explanation:
      'Bedrock runtime APIs send prompts to models. RDS, EBS, and SNS are not model inference interfaces.',
    tags: ['bedrock', 'inference'],
  },
  {
    domain: 3,
    stem: 'When selecting a foundation model for summarization, which criteria matter most? (Choose TWO)',
    correct: ['Supported context length for your documents.', 'Quality and cost trade-offs for summarization tasks.'],
    wrong: ['The alphabetical order of service names in the IAM console.', 'The default VPC CIDR block for the Region.'],
    explanation:
      'Context window and quality/cost drive summarization fit. IAM console ordering and default VPC CIDR blocks do not indicate model suitability.',
    tags: ['model-selection', 'bedrock'],
    choose: 2,
  },
  {
    domain: 3,
    stem: 'How can Amazon Bedrock Agents help a support workflow?',
    correct: ['They can call approved tools (for example Lambda functions) to look up orders and compose answers.'],
    wrong: [
      'They replace Amazon Connect telephony entirely.',
      'They automatically grant AdministratorAccess to all users.',
      'They store models only in client browser localStorage.',
    ],
    explanation:
      'Agents orchestrate tool use for tasks like ticket lookup. They do not replace phone systems, widen IAM privileges, or mandate client-side model storage.',
    tags: ['agents', 'bedrock'],
  },
  {
    domain: 3,
    stem: 'What is the benefit of using Provisioned Throughput for a high-volume Bedrock model?',
    correct: ['Reserved model capacity with predictable performance for steady production traffic.'],
    wrong: [
      'Unlimited free tokens for any model.',
      'Automatic deletion of guardrails.',
      'Bypass of all CloudTrail logging.',
    ],
    explanation:
      'Provisioned Throughput buys dedicated capacity. It is not free, does not remove guardrails, and does not disable auditing.',
    tags: ['bedrock', 'throughput'],
  },
  {
    domain: 3,
    stem: 'Which data ingestion steps are typical when creating a Bedrock Knowledge Base from Amazon S3 documents?',
    correct: ['Chunk documents, embed chunks with an embedding model, and index vectors in a configured vector store.'],
    wrong: [
      'Convert PDFs to IAM access keys.',
      'Mount S3 as RAM on a laptop only.',
      'Train a new tokenizer from scratch for each PDF page.',
    ],
    explanation:
      'Knowledge Bases pipeline chunks, embeds, and indexes for retrieval. IAM keys, local RAM mounts, and per-page tokenizer training are not the managed flow.',
    tags: ['knowledge-bases', 'rag'],
  },
  {
    domain: 3,
    stem: 'Which Amazon Bedrock resource stores chunked document embeddings used for retrieval-augmented generation?',
    correct: ['A Knowledge Base for Amazon Bedrock connected to a vector store.'],
    wrong: [
      'An Amazon S3 bucket lifecycle rule without indexing.',
      'An AWS KMS grant that encrypts prompts only.',
      'An IAM SAML identity provider metadata document.',
    ],
    explanation:
      'Knowledge Bases chunk source data, embed chunks, and index vectors for retrieval. S3 lifecycle rules, KMS grants, and SAML metadata do not provide managed RAG storage.',
    tags: ['knowledge-bases', 'rag', 'bedrock'],
  },
  {
    domain: 3,
    stem: 'What is prompt chaining?',
    correct: ['Splitting a complex task into sequential prompts where each step output feeds the next step.'],
    wrong: [
      'Linking IAM roles in a chain of trust without models.',
      'Concatenating every S3 object into one prompt regardless of size.',
      'Disabling retrieval to save tokens.',
    ],
    explanation:
      'Prompt chaining decomposes workflows across steps. IAM chains, blind S3 concatenation, and dropping retrieval are different (often harmful) ideas.',
    tags: ['prompting', 'agents'],
  },
  {
    domain: 3,
    stem: 'Which Amazon Q capability helps developers inside an IDE with AWS-aware suggestions?',
    correct: ['Amazon Q Developer.'],
    wrong: ['Amazon Q Ledger blockchain.', 'Amazon Q Snowmobile transport.', 'Amazon Q Hardware VPN client only.'],
    explanation:
      'Amazon Q Developer assists with code and AWS API guidance in dev tools. Other distractors are fictional products.',
    tags: ['amazon-q'],
  },
  {
    domain: 3,
    stem: 'Why include source citations in RAG-powered answers shown to employees?',
    correct: ['So users can verify facts against the retrieved documents and spot unsupported claims.'],
    wrong: [
      'To increase hallucinations intentionally.',
      'To avoid storing embeddings.',
      'To bypass Amazon Bedrock Guardrails automatically.',
    ],
    explanation:
      'Citations improve transparency and trust. They do not promote hallucinations, remove embeddings, or disable guardrails.',
    tags: ['rag', 'responsible-ai'],
  },
  {
    domain: 3,
    stem: 'A multilingual chatbot must answer in the user language while retrieving English-only docs. What approach fits?',
    correct: ['Retrieve in the indexed language, then instruct the model to translate and answer in the user language.'],
    wrong: [
      'Discard non-English user questions entirely.',
      'Store translations only in CloudWatch dashboards.',
      'Require users to fine-tune a new foundation model daily.',
    ],
    explanation:
      'Models can translate during generation after English retrieval. Blocking users, using dashboards as storage, or daily full fine-tunes are impractical.',
    tags: ['bedrock', 'localization'],
  },
  {
    domain: 3,
    stem: 'Which metric helps monitor latency of generative endpoints in production?',
    correct: ['Amazon CloudWatch metrics for invocation duration and error rates on the application or Bedrock integration.'],
    wrong: ['S3 inventory report frequency only.', 'IAM Access Analyzer findings count only.', 'AWS Budgets email alerts only.'],
    explanation:
      'CloudWatch tracks latency and errors for services you instrument. S3 inventory, Access Analyzer, and Budgets do not replace inference latency monitoring.',
    tags: ['monitoring', 'bedrock'],
  },
  {
    domain: 3,
    stem: 'What is the purpose of chunk overlap when indexing documents for RAG?',
    correct: ['Preserve context across chunk boundaries so answers are not missing sentences split between chunks.'],
    wrong: [
      'Increase IAM policy size.',
      'Disable vector search.',
      'Force models to ignore metadata.',
    ],
    explanation:
      'Overlapping chunks reduces boundary information loss. IAM policy size, disabling vectors, and ignoring metadata are unrelated.',
    tags: ['rag', 'knowledge-bases'],
  },
  {
    domain: 3,
    stem: 'Which Bedrock customization approach uses labeled prompt-response pairs to specialize a model?',
    correct: ['Fine-tuning on Amazon Bedrock using labeled prompt-response pairs.'],
    wrong: [
      'Continued pretraining on unlabeled domain text only.',
      'Rotating KMS keys hourly without retraining.',
      'Switching from HTTPS to HTTP for APIs.',
    ],
    explanation:
      'Fine-tuning specializes a model with labeled input-output examples. Continued pretraining uses unlabeled text; KMS rotation and HTTP downgrades do not update model weights.',
    tags: ['fine-tuning', 'bedrock'],
  },
  {
    domain: 3,
    stem: 'In Agents for Amazon Bedrock, what is the purpose of an action group?',
    correct: ['It defines tools and OpenAPI schemas the agent can invoke to complete tasks against your APIs.'],
    wrong: [
      'It stores foundation model weights for offline training only.',
      'It replaces Amazon Bedrock Guardrails automatically.',
      'It encrypts all S3 buckets with a default CMK.',
    ],
    explanation:
      'Action groups expose structured tools to agents. They do not host model weights, remove guardrails, or manage default bucket encryption.',
    tags: ['agents', 'bedrock'],
  },
  {
    domain: 3,
    stem: 'How does Amazon Kendra differ from using Amazon OpenSearch Service as a vector store for RAG?',
    correct: ['Kendra is a managed enterprise search service with connectors and relevance tuning; OpenSearch Service is often customer-managed and flexible for custom vector plus keyword search.'],
    wrong: [
      'Kendra only stores binary executables.',
      'OpenSearch cannot index text.',
      'Both are identical products with the same APIs.',
    ],
    explanation:
      'Kendra is a managed enterprise search service; OpenSearch is a flexible search/analytics engine often used as a vector store.',
    tags: ['kendra', 'opensearch'],
  },
  {
    domain: 3,
    stem: 'What is few-shot prompting?',
    correct: ['Including a small number of input-output examples in the prompt to steer model behavior.'],
    wrong: [
      'Training a model with zero examples ever.',
      'Sending only image data without text.',
      'Using exclusively batch inference at night.',
    ],
    explanation:
      'Few-shot adds exemplars in-context. Zero-shot lacks examples; the other options confuse modality and scheduling.',
    tags: ['prompting'],
  },
  {
    domain: 3,
    stem: 'Which practices improve RAG answer quality? (Choose THREE)',
    correct: [
      'Tune chunk size for your documents.',
      'Filter retrieved passages by metadata (for example department).',
      'Evaluate answers with human review on a golden question set.',
    ],
    wrong: ['Skip evaluation because retrieval always guarantees truth.', 'Store secrets inside prompts for convenience.'],
    explanation:
      'Chunking, metadata filters, and evaluation improve grounding. Retrieval does not guarantee truth; secrets in prompts are unsafe.',
    tags: ['rag', 'evaluation'],
    choose: 3,
  },
  {
    domain: 3,
    stem: 'Which Amazon Bedrock capability runs automated model evaluation jobs against your own prompt datasets?',
    correct: ['Model evaluation jobs in Amazon Bedrock.'],
    wrong: [
      'AWS Trusted Advisor checks only.',
      'Amazon S3 Storage Lens dashboards only.',
      'AWS Budgets cost anomaly detection without model metrics.',
    ],
    explanation:
      'Bedrock model evaluation compares models on your datasets with built-in and custom metrics. Trusted Advisor, Storage Lens, and Budgets alone do not score generative outputs.',
    tags: ['bedrock', 'evaluation'],
  },
  {
    domain: 3,
    stem: 'Which Amazon Transcribe feature supports real-time captioning for live events?',
    correct: ['Amazon Transcribe streaming transcription.'],
    wrong: ['Amazon Transcribe static IAM role reports.', 'Amazon Transcribe S3 Glacier vault locks.', 'Amazon Transcribe Route 53 health checks.'],
    explanation:
      'Transcribe streaming returns partial transcripts in real time. The distractors mix unrelated IAM, Glacier, and DNS concepts.',
    tags: ['transcribe'],
  },
  {
    domain: 3,
    stem: 'When tuning chunk size for a Bedrock Knowledge Base, what does increasing chunk size typically affect?',
    correct: ['Retrieval returns longer passages with more local context but may miss precise facts that span fewer sentences.'],
    wrong: [
      'It disables the embedding model automatically.',
      'It forces the vector index to store only binary files.',
      'It removes the need for any prompt instructions.',
    ],
    explanation:
      'Larger chunks carry more surrounding context per hit but can blend unrelated sentences; embedding and prompts remain required.',
    tags: ['knowledge-bases', 'rag'],
  },
  {
    domain: 3,
    stem: 'An image-generation use case needs a managed API on Bedrock. What should you verify first?',
    correct: ['That the chosen Bedrock image model is enabled in the account Region and allowed by your use policy.'],
    wrong: [
      'That EC2 Classic is available.',
      'That Snowmobile is scheduled for pickup.',
      'That IAM users cannot use MFA.',
    ],
    explanation:
      'Model access and Region availability gate Bedrock usage. EC2 Classic, Snowmobile, and disabling MFA are unrelated or unsafe.',
    tags: ['bedrock', 'model-selection'],
  },
  {
    domain: 3,
    stem: 'How can AWS Lambda complement Bedrock in production chatbots?',
    correct: ['Lambda can preprocess requests, enforce auth, call Bedrock, and post-process responses at scale.'],
    wrong: [
      'Lambda replaces Bedrock models entirely without APIs.',
      'Lambda can only run on premises.',
      'Lambda prohibits environment variables.',
    ],
    explanation:
      'Lambda is a common orchestration layer around Bedrock runtime calls. It does not replace foundation models or forbid configuration.',
    tags: ['lambda', 'bedrock'],
  },
  {
    domain: 3,
    stem: 'Which Amazon Polly feature supports lifelike speech for accessibility features?',
    correct: ['Neural text-to-speech voices.'],
    wrong: ['S3 bucket versioning.', 'AWS Config rules.', 'Direct Connect virtual interfaces.'],
    explanation:
      'Polly neural voices improve synthesized speech quality. S3 versioning, Config, and Direct Connect are unrelated.',
    tags: ['polly'],
  },
  {
    domain: 3,
    stem: 'A team compares two prompts for the same task. What is a sound evaluation method?',
    correct: ['Use a fixed test set and measure quality, latency, and cost for each prompt variant.'],
    wrong: [
      'Pick whichever answer is longest.',
      'Disable guardrails to maximize creativity only.',
      'Change the model ID on every request randomly without recording results.',
    ],
    explanation:
      'Controlled test sets with quality, latency, and cost metrics enable prompt comparison. Length, disabled safety, and random model hopping are not rigorous.',
    tags: ['evaluation', 'prompting'],
  },
]

const all = [...rows, ...domain2, ...domain3]
if (all.length !== 65) {
  throw new Error(`Expected 65 rows, got ${all.length} (d1=${rows.length} d2=${domain2.length} d3=${domain3.length})`)
}

const domainCounts = { 1: 0, 2: 0, 3: 0 }
for (const row of all) domainCounts[row.domain as 1 | 2 | 3] += 1
if (domainCounts[1] !== 15 || domainCounts[2] !== 25 || domainCounts[3] !== 25) {
  throw new Error(`Domain rebalance mismatch: ${JSON.stringify(domainCounts)}`)
}

const header = [
  'question_number',
  'question',
  'correct_choices',
  'incorrect_choices',
  'metadata',
  'explanations',
  'tags',
  'cert',
  'domain',
  'contributor',
  'license_note',
]

const lines = [header.join(',')]
for (const [index, row] of all.entries()) {
  let stem = row.stem
  if (row.choose === 2 && !/choose two/i.test(stem)) stem = `${stem} (Choose TWO)`
  if (row.choose === 3 && !/choose three/i.test(stem)) stem = `${stem} (Choose THREE)`
  const domainLabel = `AIF Domain ${row.domain}`
  const record = [
    String(index + 1),
    stem,
    jsonArr(row.correct),
    jsonArr(row.wrong),
    JSON.stringify({ source: 'foxtrot-aif-expansion-2026' }),
    jsonArr([row.explanation]),
    jsonArr(row.tags),
    'aif',
    domainLabel,
    'cursor-agent',
    'Original content for AICO Foxtrot educational use.',
  ]
  lines.push(record.map(escCell).join(','))
}

const outPath = path.join(
  fileURLToPath(new URL('../question-banks/incoming/aif-foxtrot-domains-1-3-2026.csv', import.meta.url)),
)
fs.writeFileSync(outPath, `${lines.join('\n')}\n`)
console.log(`wrote ${outPath} (${all.length} rows)`)