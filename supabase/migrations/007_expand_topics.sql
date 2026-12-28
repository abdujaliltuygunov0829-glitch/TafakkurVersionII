-- =============================================================================
-- Project TAFAKKUR — Migration 007: Expand Curated Topic Catalog (+30 Topics)
-- Brings the active catalog from 15 to 45 balanced, non-partisan propositions
-- across all 6 canonical categories (technology, education, ethics, work,
-- society, philosophy). Fully idempotent via ON CONFLICT (slug) DO NOTHING.
-- Target: Supabase PostgreSQL 17 (core gen_random_uuid(), never uuidv7()).
-- =============================================================================

begin;

insert into public.topics (
  slug,
  title,
  category,
  difficulty,
  neutral_context,
  position_a_label,
  position_b_label,
  key_concepts_json,
  common_args_json,
  counterargs_json,
  factual_claims_json,
  ethical_dimensions_json,
  eval_guidance_json
)
values
  -- =========================================================================
  -- TECHNOLOGY (5)
  -- =========================================================================
  (
    'open-source-frontier-ai-weights',
    'Should frontier AI model weights be released open-source?',
    'technology',
    'hard',
    'Releasing trained model weights allows independent researchers, startups, and public institutions to inspect, audit, and build on frontier AI systems. However, once weights are public they cannot be recalled, raising concerns about irreversible misuse, safety guardrails being stripped, and asymmetric bio- or cyber-risks compared to gated API access.',
    'Frontier AI model weights should be openly released to maximize transparency, competition, and public-interest auditing',
    'Frontier AI model weights should remain access-controlled until independent safety thresholds are verifiably met',
    '["open weights", "irreversibility", "independent auditing", "market concentration", "dual-use risk"]'::jsonb,
    '{
      "POSITION_A": [
        "Open weights allow thousands of independent security researchers to discover and patch flaws rather than relying on a handful of private labs.",
        "Restricting frontier models to closed APIs entrenches oligopolies and concentrates cultural and economic power.",
        "Open ecosystems have historically accelerated defensive cybersecurity and scientific reproducibility."
      ],
      "POSITION_B": [
        "Unlike traditional software, fine-tuning open weights can trivially strip safety guardrails with no way to recall copies once leaked.",
        "Staged or vetted access preserves research scrutiny while limiting catastrophic dual-use proliferation.",
        "Commercial API providers can monitor abuse patterns and deploy rapid mitigations across all users simultaneously."
      ]
    }'::jsonb,
    '{
      "POSITION_A": [
        "Defensive benefits only outweigh offensive risks if defenders can patch faster than malicious actors can exploit capabilities.",
        "Open-weight transparency does not automatically reveal training data provenance or hidden backdoors."
      ],
      "POSITION_B": [
        "Closed governance can normalize regulatory capture where incumbents define safety rules that lock out smaller competitors.",
        "High-capability systems eventually commoditize, so delaying open release may only postpone adaptation."
      ]
    }'::jsonb,
    '[
      "Safety fine-tuning on open-weight models can often be reversed with modest compute and small datasets.",
      "Academic labs frequently depend on open-weight models to run reproducible interpretability experiments."
    ]'::jsonb,
    '[
      "Balancing democratic access to transformative tools against low-probability, high-severity harm",
      "Accountability when downstream actors modify open systems"
    ]'::jsonb,
    '{
      "strong_signals": ["distinguishes marginal risk over existing tools from absolute risk", "weighs reversibility and governance trade-offs"],
      "common_misses": ["conflating open weights with full open-source training pipelines", "assuming all frontier models carry identical misuse profiles"]
    }'::jsonb
  ),
  (
    'mandatory-ai-content-watermarking',
    'Should platforms be legally required to watermark AI-generated media?',
    'technology',
    'medium',
    'Synthetic images, audio, and video are increasingly indistinguishable from camera-captured media. Technical standards such as cryptographic provenance metadata and imperceptible watermarks offer ways to label synthetic outputs, though critics question their durability against cropping, re-encoding, and non-compliant tools.',
    'Lawmakers should require major AI platforms to embed standardized provenance watermarks on synthetic media',
    'Mandatory AI watermarking is technically brittle and risks creating a false sense of trust in unlabeled media',
    '["content provenance", "cryptographic signatures", "adversarial removal", "media literacy", "compliance gaps"]'::jsonb,
    '{
      "POSITION_A": [
        "Even imperfect watermarks raise friction against casual deception and give newsrooms and platforms a shared verification baseline.",
        "Cryptographic provenance standards can verify authentic camera captures alongside synthetic edits.",
        "Clear disclosure norms protect consumers without banning lawful synthetic expression."
      ],
      "POSITION_B": [
        "Simple screenshots, compression, or open-source generators easily bypass watermarks, leaving bad actors unaffected.",
        "If audiences assume unlabeled media is authentic, subtle unwatermarked fakes become more persuasive, not less.",
        "Compliance costs fall disproportionately on law-abiding creators and small startups."
      ]
    }'::jsonb,
    '{
      "POSITION_A": [
        "A mandate that only binds compliant labs may fail against offshore or local model deployments.",
        "Over-broad labeling can flag minor photo retouching alongside fabricated news."
      ],
      "POSITION_B": [
        "Seatbelts and food labels are imperfect yet still measurably reduce harm at population scale.",
        "Combining hardware capture signatures with synthetic watermarks addresses the unlabeled-media gap."
      ]
    }'::jsonb,
    '[
      "Metadata tags are commonly stripped by messaging apps and social platforms unless preserved explicitly.",
      "Coalition standards such as C2PA use cryptographic manifests to record edit histories."
    ]'::jsonb,
    '[
      "Public trust in shared visual evidence",
      "Free artistic expression versus consumer right to know how media was produced"
    ]'::jsonb,
    '{
      "strong_signals": ["addresses the false-sense-of-trust objection directly", "distinguishes cryptographic provenance from fragile pixel watermarks"],
      "common_misses": ["treating watermarking as either 100% foolproof or 100% useless", "ignoring minor AI-assisted edits versus fully fabricated scenes"]
    }'::jsonb
  ),
  (
    'right-to-repair-consumer-electronics',
    'Should electronics makers be legally required to support right-to-repair?',
    'technology',
    'easy',
    'Modern smartphones, laptops, and appliances increasingly rely on proprietary fasteners, glued batteries, and software part-pairing that limit repairs to manufacturer-authorized centers. Right-to-repair laws require manufacturers to supply parts, tools, and diagnostic manuals to owners and independent shops.',
    'Manufacturers should be legally required to provide parts, manuals, and diagnostic tools for independent repair',
    'Manufacturers should retain design freedom to restrict repairs for safety, security, and hardware miniaturization',
    '["planned obsolescence", "part pairing", "e-waste", "device security", "design trade-offs"]'::jsonb,
    '{
      "POSITION_A": [
        "Extending device lifespans cuts electronic waste and lowers repair costs for households and small businesses.",
        "Software locks on genuine replacement parts function as anti-competitive aftermarket monopolies.",
        "Independent repair shops serve rural and lower-income communities where official service centers are absent."
      ],
      "POSITION_B": [
        "Tightly integrated, sealed designs enable waterproofing, thinner form factors, and stronger tamper-resistant security.",
        "Unqualified battery or biometric-sensor repairs can introduce fire hazards, data leaks, or counterfeit components.",
        "Mandating multi-year spare-parts inventories raises upfront manufacturing costs for all buyers."
      ]
    }'::jsonb,
    '{
      "POSITION_A": [
        "High-density components and waterproof seals genuinely increase repair complexity independent of corporate lock-in.",
        "Stolen-device deterrence is one stated rationale for component serialization."
      ],
      "POSITION_B": [
        "Security modules can protect user data without blocking routine battery or screen replacements.",
        "Automotive markets have operated under independent-repair access rules for decades without halting innovation."
      ]
    }'::jsonb,
    '[
      "Global electronic waste exceeds tens of millions of metric tons annually, with only a fraction formally recycled.",
      "Several jurisdictions have enacted tiered right-to-repair laws covering consumer devices and agricultural equipment."
    ]'::jsonb,
    '[
      "True ownership of purchased physical goods",
      "Environmental stewardship versus product safety and intellectual property"
    ]'::jsonb,
    '{
      "strong_signals": ["separates legitimate safety/waterproofing engineering from artificial software locks", "considers stolen-parts deterrence"],
      "common_misses": ["assuming every sealed design is purely malicious", "ignoring aftermarket pricing power"]
    }'::jsonb
  ),
  (
    'end-to-end-encryption-law-enforcement',
    'Should messaging apps preserve strict end-to-end encryption without backdoors?',
    'technology',
    'hard',
    'End-to-end encryption ensures that only communicating endpoints can read message contents, shielding journalists, activists, businesses, and everyday citizens from interception. Law enforcement agencies argue that default encryption obstructs investigations into serious crimes and propose lawful-access mechanisms or client-side scanning.',
    'Messaging platforms should maintain uncompromising end-to-end encryption with no lawful-access backdoors',
    'Messaging platforms should implement audited lawful-access or on-device safety mechanisms for severe criminal investigations',
    '["cryptographic integrity", "client-side scanning", "lawful access", "attack surface", "civil liberties"]'::jsonb,
    '{
      "POSITION_A": [
        "Cryptographic experts widely warn that any exceptional-access mechanism creates a systemic vulnerability exploitable by hostile actors.",
        "Strong encryption protects vital infrastructure, journalists, dissidents, and vulnerable minorities worldwide.",
        "Investigators still retain lawful access to metadata, endpoints under warrant, and traditional investigative methods."
      ],
      "POSITION_B": [
        "Absolute technical immunity can shield severe exploitation networks and violent conspiracies even when courts issue valid warrants.",
        "Narrowly scoped, cryptographically audited scanning for verified illegal hashes could target severe harms without reading general chat.",
        "Every other communication medium in democratic societies balances privacy with judicially overseen warrants."
      ]
    }'::jsonb,
    '{
      "POSITION_A": [
        "Metadata and endpoint seizures are often insufficient when perpetrators operate across jurisdictions using ephemeral devices.",
        "Society accepts imperfect security trade-offs elsewhere when child safety or public danger is acute."
      ],
      "POSITION_B": [
        "Once client-side scanning infrastructure exists on every phone, authoritarian or future governments can trivially expand the blocklist.",
        "Even targeted hash-matching systems suffer from adversarial collisions and false positives."
      ]
    }'::jsonb,
    '[
      "End-to-end encrypted platforms still typically process routing metadata such as timestamps and account identifiers.",
      "Client-side scanning shifts inspection from encrypted transit to the user device prior to encryption."
    ]'::jsonb,
    '[
      "Protecting vulnerable victims of severe crime versus safeguarding universal private communication",
      "Global precedent set when democratic states mandate access tools"
    ]'::jsonb,
    '{
      "strong_signals": ["engages the scope-creep risk of client-side scanning", "acknowledges genuine investigative blind spots without dismissing them"],
      "common_misses": ["confusing metadata access with message-body decryption", "claiming a backdoor can easily be limited to only good actors"]
    }'::jsonb
  ),
  (
    'algorithmic-feeds-chronological-default',
    'Should major social networks default to chronological feeds over algorithmic ranking?',
    'technology',
    'easy',
    'Engagement-ranked feeds select and order posts to maximize time spent and interaction, helping users discover niche creators but also amplifying outrage and compulsive scrolling. Chronological feeds show posts strictly in reverse time order from accounts a user deliberately chose to follow.',
    'Major social networks should default to chronological feeds and make algorithmic ranking strictly opt-in',
    'Algorithmic ranking should remain the default because it improves discovery and reduces information overload',
    '["engagement optimization", "information overload", "creator discovery", "choice architecture", "attention economy"]'::jsonb,
    '{
      "POSITION_A": [
        "Chronological feeds give users predictable agency and a natural stopping point instead of infinite outrage-optimized loops.",
        "Defaults shape behavior powerfully; making ranking opt-in aligns platform incentives with intentional following.",
        "Reducing opaque engagement boosts limits the viral spread of sensationalized or polarizing posts."
      ],
      "POSITION_B": [
        "Users who follow hundreds of accounts face noisy, unusable firehoses in pure chronological order where prolific posters drown out friends.",
        "Ranking algorithms allow small and emerging creators from underrepresented communities to reach audiences without existing fame.",
        "Quality-weighted ranking can demote spam and low-effort bots more effectively than raw timestamps."
      ]
    }'::jsonb,
    '{
      "POSITION_A": [
        "Pure chronology rewards accounts that post incessantly or automate reposts at peak hours.",
        "Most users voluntarily switch back to personalized feeds when chronological streams feel cluttered."
      ],
      "POSITION_B": [
        "Engagement signals frequently conflate anger and compulsion with genuine user satisfaction.",
        "Platforms can filter spam without opaque black-box amplification of emotional conflict."
      ]
    }'::jsonb,
    '[
      "Several social platforms offer chronological tabs, though default feeds remain algorithmically sorted.",
      "Studies of feed experiments show chronological feeds reduce total time on platform while altering political exposure patterns."
    ]'::jsonb,
    '[
      "User autonomy over attention versus curated convenience",
      "Fair visibility for independent creators"
    ]'::jsonb,
    '{
      "strong_signals": ["distinguishes spam filtering from engagement-maximizing amplification", "addresses default bias and creator discovery"],
      "common_misses": ["treating all ranking algorithms as identical outrage engines", "ignoring how noisy pure chronological feeds get at scale"]
    }'::jsonb
  ),

  -- =========================================================================
  -- EDUCATION (5)
  -- =========================================================================
  (
    'ai-tutors-in-k12-classrooms',
    'Should public K-12 schools integrate AI tutors into core subjects?',
    'education',
    'easy',
    'One-on-one human tutoring has long been associated with large learning gains, yet public school budgets rarely support it at scale. Adaptive AI tutors can offer immediate hints, practice problems, and multilingual explanations, while raising concerns about over-reliance, factual errors, student privacy, and weakened teacher-student relationships.',
    'Public K-12 schools should integrate supervised AI tutors to personalize practice and close learning gaps',
    'Public K-12 schools should keep AI tutors out of core instruction to protect foundational thinking and human mentorship',
    '["personalized mastery", "cognitive offloading", "productive struggle", "student data privacy", "teacher augmentation"]'::jsonb,
    '{
      "POSITION_A": [
        "Adaptive AI tutors can give struggling students patient, step-by-step scaffolding that overworked teachers lack time to provide individually.",
        "Immediate feedback helps students correct misconceptions before habits solidify, especially in math and languages.",
        "Public deployment narrows the gap between wealthy families who hire private tutors and under-resourced schools."
      ],
      "POSITION_B": [
        "Easy automated hints risk short-circuiting productive struggle, eroding deep comprehension and writing stamina.",
        "Hallucinated explanations and sycophantic responses can silently reinforce conceptual errors in young learners.",
        "Routing minors through commercial AI platforms creates long-term student data privacy and vendor lock-in risks."
      ]
    }'::jsonb,
    '{
      "POSITION_A": [
        "Students routinely use AI tools as answer generators unless software and pedagogy are tightly constrained.",
        "Procurement and training costs may divert funding from hiring qualified human teachers."
      ],
      "POSITION_B": [
        "Banning AI inside public schools leaves lower-income students behind while affluent peers use tutors at home.",
        "Socratic-mode tutors designed to ask guiding questions can support rather than replace human teachers."
      ]
    }'::jsonb,
    '[
      "Research on human one-on-one tutoring consistently finds stronger achievement gains than large-group lecture alone.",
      "Early classroom trials show AI tools help most when designed as guided coaches rather than direct answer engines."
    ]'::jsonb,
    '[
      "Educational equity across socioeconomic groups",
      "Children''s cognitive development and data protection"
    ]'::jsonb,
    '{
      "strong_signals": ["distinguishes Socratic scaffolding from direct answer generation", "addresses equity if banned in public schools but used privately"],
      "common_misses": ["treating AI tutors as replacing teachers completely", "ignoring student privacy or hallucination verification"]
    }'::jsonb
  ),
  (
    'mandatory-financial-literacy-high-school',
    'Should personal financial literacy be a mandatory high school graduation requirement?',
    'education',
    'easy',
    'Young adults increasingly face complex decisions involving student loans, credit cards, digital lending, and retirement savings immediately after high school. Supporters argue compulsory coursework prevents costly mistakes, while skeptics contend that classroom instruction fades quickly and crowds out core academic skills or misses structural income barriers.',
    'High schools should require a standalone personal financial literacy course for graduation',
    'Financial literacy should remain optional or integrated briefly rather than a mandatory graduation requirement',
    '["compounding interest", "curriculum crowding", "just-in-time learning", "behavioral bias", "structural poverty"]'::jsonb,
    '{
      "POSITION_A": [
        "Basic fluency in interest rates, taxes, budgeting, and predatory loans equips every graduate for unavoidable adult decisions.",
        "Students from households without financial mentors benefit most from universal classroom instruction.",
        "Empirical evaluations of state mandates show measurable reductions in high-cost borrowing and credit delinquency."
      ],
      "POSITION_B": [
        "Abstract lessons taught years before students sign a lease or mortgage suffer steep retention decay compared to just-in-time guidance.",
        "Adding mandatory courses crowds out core math, science, or humanities electives and strains teacher staffing.",
        "Focusing on individual budgeting can obscure structural causes of financial distress such as low wages and housing costs."
      ]
    }'::jsonb,
    '{
      "POSITION_A": [
        "Poorly designed mandates taught by under-trained staff can become rote worksheets with little real-world transfer.",
        "Strong quantitative reasoning in core math may already transfer to financial calculations."
      ],
      "POSITION_B": [
        "Students take on college debt and first credit cards immediately at age 18, making senior-year instruction timely rather than distant.",
        "Even under structural constraints, avoiding compounding debt traps materially improves household resilience."
      ]
    }'::jsonb,
    '[
      "A growing number of U.S. states and international school systems now require at least one semester of personal finance.",
      "Meta-analyses find larger behavioral effects when instruction is practical, interactive, and close to real financial milestones."
    ]'::jsonb,
    '[
      "Preparing citizens for economic autonomy",
      "Avoiding victim-blaming while empowering practical life skills"
    ]'::jsonb,
    '{
      "strong_signals": ["weighs retention decay and curriculum opportunity cost", "separates individual literacy from structural economic factors"],
      "common_misses": ["assuming a single class solves poverty", "assuming math class automatically teaches tax and credit mechanics"]
    }'::jsonb
  ),
  (
    'letter-grades-vs-narrative-feedback',
    'Should secondary schools replace letter grades with narrative mastery assessments?',
    'education',
    'medium',
    'Letter grades (A–F) offer a compact, standardized signal of performance used for transcripts, scholarships, and university admissions. Mastery-based narrative assessments describe specific skills mastered and areas needing revision, aiming to foster intrinsic motivation at the cost of comparability and teacher workload.',
    'Secondary schools should replace traditional letter grades with mastery-based narrative assessments',
    'Secondary schools should retain letter grades alongside feedback to preserve clarity, fairness, and comparability',
    '["intrinsic motivation", "grade inflation", "teacher workload", "comparability", "feedback specificity"]'::jsonb,
    '{
      "POSITION_A": [
        "Research shows letter grades shift student focus toward chasing points and avoiding intellectual risk rather than deep mastery.",
        "A single letter collapses effort, compliance, and conceptual understanding into an ambiguous label.",
        "Specific narrative feedback tells students and parents exactly what to improve next."
      ],
      "POSITION_B": [
        "Writing thorough individualized narratives for 120+ students per teacher is unsustainable and risks generic copy-paste remarks.",
        "Letter grades and rubrics give students a clear, transparent benchmark and help universities compare applicants fairly.",
        "Subjective prose evaluations can unintentionally amplify implicit bias and disadvantage students whose parents lack time to decode jargon."
      ]
    }'::jsonb,
    '{
      "POSITION_A": [
        "Without standardized summary metrics, selective universities may rely even more heavily on high-stakes standardized tests.",
        "Some students find clear numeric targets motivating and actionable."
      ],
      "POSITION_B": [
        "Chronic grade inflation has already eroded the comparability of traditional letter grades.",
        "Competency rubrics can combine structured mastery levels with concise targeted comments without massive essays."
      ]
    }'::jsonb,
    '[
      "Several progressive independent and mastery-consortium schools successfully place graduates into selective universities using competency transcripts.",
      "Teachers in public secondary schools commonly instruct between 100 and 160 students per term."
    ]'::jsonb,
    '[
      "Fairness and transparency in evaluating young people",
      "Cultivating love of learning versus efficient institutional sorting"
    ]'::jsonb,
    '{
      "strong_signals": ["addresses teacher workload realistically", "considers downstream university admissions and bias trade-offs"],
      "common_misses": ["assuming letter grades preclude written feedback", "ignoring how implicit bias can enter narrative prose"]
    }'::jsonb
  ),
  (
    'coding-required-like-mathematics',
    'Should computer programming be a compulsory core subject alongside mathematics?',
    'education',
    'easy',
    'Software now underpins science, finance, media, and public infrastructure, prompting calls to elevate coding from an elective to a core literacy like algebra. Critics note that rapid AI code generation is changing what programming looks like and argue that computational thinking should not displace foundational reading, math, or arts.',
    'Computer programming should be a compulsory core subject across secondary education',
    'Computer programming should remain an elective while schools prioritize foundational math, logic, and literacy',
    '["computational thinking", "AI code generation", "digital divide", "opportunity cost", "foundational literacy"]'::jsonb,
    '{
      "POSITION_A": [
        "Learning to program teaches decomposition, debugging, and formal logic that transfer across disciplines.",
        "Making coding compulsory breaks demographic stereotypes that keep underrepresented students out of optional tech electives.",
        "Even with AI coding assistants, citizens need programming literacy to verify, audit, and direct automated software."
      ],
      "POSITION_B": [
        "Syntax-heavy coding courses risk becoming obsolete quickly as natural-language AI tools automate routine implementation.",
        "Public schools already struggle to recruit qualified computer science teachers and fund reliable hardware.",
        "Every compulsory subject displaces time from writing, statistics, civics, or arts that benefit 100% of students."
      ]
    }'::jsonb,
    '{
      "POSITION_A": [
        "Transfer of coding skills to general problem-solving is weaker in empirical studies than advocates often claim.",
        "Poorly staffed mandatory classes can alienate students rather than inspire them."
      ],
      "POSITION_B": [
        "Foundational programming concepts—state, loops, abstraction, verification—outlast any single language or AI tool.",
        "Leaving coding strictly elective preserves inequitable access between affluent and underfunded districts."
      ]
    }'::jsonb,
    '[
      "Countries such as England and Estonia have embedded computing curricula across primary and secondary grades.",
      "Elective computer science enrollments historically show persistent gender and socioeconomic gaps."
    ]'::jsonb,
    '[
      "Equitable preparation for an algorithmic society",
      "Respecting diverse human talents beyond technical fields"
    ]'::jsonb,
    '{
      "strong_signals": ["distinguishes durable algorithmic thinking from perishable syntax", "addresses teacher supply and curriculum trade-offs"],
      "common_misses": ["claiming everyone will become a software engineer", "ignoring how AI changes the nature of entry-level coding"]
    }'::jsonb
  ),
  (
    'legacy-admissions-higher-education',
    'Should universities abolish legacy preferences in undergraduate admissions?',
    'education',
    'medium',
    'Many selective private universities grant admissions advantages to children of alumni, citing multi-generational community cohesion and charitable donations that fund financial aid. Opponents argue legacy preferences entrench hereditary privilege and undermine meritocratic fairness, especially after courts curtailed other admissions preferences.',
    'Universities should abolish legacy preferences to uphold meritocratic and socioeconomic fairness',
    'Private universities should retain the discretion to weigh alumni ties to sustain community stewardship and financial aid funding',
    '["meritocracy", "intergenerational mobility", "alumni philanthropy", "institutional autonomy", "financial aid"]'::jsonb,
    '{
      "POSITION_A": [
        "Admission to influential institutions should reflect an applicant''s own achievements and potential, not parental pedigree.",
        "Legacy preferences disproportionately favor wealthy families, compounding advantages already enjoyed in test prep and schooling.",
        "Universities that eliminated legacy preferences saw strong alumni giving continue without sacrificing selectivity."
      ],
      "POSITION_B": [
        "Private universities rely heavily on alumni endowments to fund need-blind financial aid and research labs.",
        "Legacy status is rarely decisive on its own; admitted legacies typically meet high academic standards while strengthening yield and community continuity.",
        "Independent institutions should be free to define holistic missions beyond purely standardized metrics."
      ]
    }'::jsonb,
    '{
      "POSITION_A": [
        "Even without explicit legacy boxes, wealth still shapes admissions through essays, athletics, and feeder schools.",
        "Smaller private colleges with modest endowments face tighter fundraising margins than elite universities."
      ],
      "POSITION_B": [
        "Empirical studies of elite institutions find little statistically significant drop in overall alumni giving after dropping legacy preferences.",
        "Funding scholarships by reserving seats for wealthy donors'' children trades institutional revenue for public legitimacy."
      ]
    }'::jsonb,
    '[
      "Several top institutions, including MIT, Johns Hopkins, and Amherst, do not consider legacy status in admissions.",
      "Public university systems in multiple states prohibit legacy preferences by law or board policy."
    ]'::jsonb,
    '[
      "Equal opportunity versus private institutional freedom",
      "Fairness of using inherited status in high-stakes selection"
    ]'::jsonb,
    '{
      "strong_signals": ["engages the empirical link between legacy status and fundraising", "distinguishes elite endowments from smaller private colleges"],
      "common_misses": ["assuming legacy admits are unqualified", "treating abolishing legacy status as solving wealth inequality in admissions alone"]
    }'::jsonb
  ),

  -- =========================================================================
  -- ETHICS (5)
  -- =========================================================================
  (
    'opt-out-organ-donation-policy',
    'Should countries adopt an opt-out system for organ donation?',
    'ethics',
    'medium',
    'Demand for transplantable organs consistently exceeds supply, leading to preventable deaths on waiting lists. Under opt-out (presumed consent) systems, adults are registered as potential donors unless they explicitly record a refusal, whereas opt-in systems require affirmative consent during life or from surviving relatives.',
    'Countries should adopt an opt-out organ donation default with an easy, accessible registry to refuse',
    'Organ donation should remain strictly opt-in so bodily consent is always explicit rather than presumed',
    '["presumed consent", "bodily autonomy", "choice architecture", "family veto", "transplant infrastructure"]'::jsonb,
    '{
      "POSITION_A": [
        "Polls show most citizens support organ donation in principle but never complete registration paperwork due to inertia.",
        "A frictionless opt-out registry preserves full individual refusal rights while aligning defaults with lifesaving preferences.",
        "Normalizing donation as a civic default can shift cultural attitudes and reduce uncertainty for grieving families."
      ],
      "POSITION_B": [
        "Silence or administrative inaction is not genuine informed consent over one''s body after death.",
        "Opt-out defaults risk eroding medical trust, especially among marginalized communities with lower awareness of how to opt out.",
        "Comparative studies show hospital coordination and ICU infrastructure drive donation rates more reliably than legal defaults alone."
      ]
    }'::jsonb,
    '{
      "POSITION_A": [
        "In practice, soft opt-out countries still allow grieving families to override donation, muting the expected surge in supply.",
        "Without heavy public outreach, disadvantaged groups may be over-represented among unintentional donors."
      ],
      "POSITION_B": [
        "Pure opt-in systems also fail to reflect the true wishes of millions who wanted to donate but forgot to sign up.",
        "Mandated-choice prompts during license renewals offer an alternative that forces explicit answers without presuming consent."
      ]
    }'::jsonb,
    '[
      "Spain''s world-leading donation rates combine an opt-out law with specialized hospital transplant coordinators and family outreach.",
      "Several nations that switched to soft opt-out saw modest or mixed gains without parallel investments in clinical capacity."
    ]'::jsonb,
    '[
      "Posthumous bodily autonomy versus duty to save identifiable lives",
      "Ethical limits of behavioral nudges in medicine"
    ]'::jsonb,
    '{
      "strong_signals": ["distinguishes hard vs soft opt-out and mentions family veto", "evaluates hospital infrastructure alongside legal defaults"],
      "common_misses": ["assuming opt-out automatically doubles organ supply", "ignoring mandated-choice middle grounds"]
    }'::jsonb
  ),
  (
    'human-gene-editing-prevent-disease',
    'Should heritable human gene editing be allowed to prevent severe genetic diseases?',
    'ethics',
    'hard',
    'CRISPR and base-editing tools can alter DNA in human embryos, eggs, or sperm so changes pass to future generations. While somatic gene therapy treats an individual without affecting descendants, germline editing raises deep questions about safety, multi-generational consent, disability rights, and the boundary between therapy and enhancement.',
    'Regulated heritable gene editing should be permitted strictly to prevent severe, untreatable monogenic diseases',
    'Heritable human gene editing should remain prohibited because its intergenerational risks and enhancement slope outweigh benefits',
    '["germline vs somatic", "intergenerational consent", "off-target edits", "therapy-enhancement boundary", "precautionary principle"]'::jsonb,
    '{
      "POSITION_A": [
        "Eliminating devastating conditions like Huntington''s or Tay-Sachs spares future children and families lifelong suffering.",
        "For rare couples where all embryos carry a severe disorder, pre-implantation genetic screening cannot provide an unaffected embryo.",
        "Strict clinical licensing can authorize clear medical prevention without permitting cosmetic or cognitive enhancement."
      ],
      "POSITION_B": [
        "Unintended off-target mutations or mosaicism would propagate irreversibly into future generations who never consented.",
        "Safe alternatives—embryo screening, donor gametes, and postnatal somatic therapies—already address the vast majority of cases.",
        "Normalizing embryo editing creates intense commercial pressure toward genetic enhancement and deepened social stratification."
      ]
    }'::jsonb,
    '{
      "POSITION_A": [
        "Even with strict initial lists of severe diseases, defining where medical prevention ends and enhancement begins is notoriously unstable.",
        "Long-term biological interactions of edited alleles may not appear until decades after birth."
      ],
      "POSITION_B": [
        "Future children also never consent to inheriting lethal genetic disorders when safe prevention exists.",
        "Blanket prohibitions risk driving desperate families toward unregulated offshore clinics."
      ]
    }'::jsonb,
    '[
      "Somatic gene therapies for sickle cell disease have already received clinical regulatory approvals.",
      "International scientific commissions currently recommend against clinical germline editing until safety and societal consensus standards are met."
    ]'::jsonb,
    '[
      "Responsibility to unborn generations who cannot consent",
      "Preventing suffering versus avoiding eugenic hierarchies"
    ]'::jsonb,
    '{
      "strong_signals": ["clearly distinguishes somatic from germline editing", "compares against existing embryo screening (PGT)"],
      "common_misses": ["conflating treating an adult patient with altering the human germline", "ignoring rare cases where embryo screening cannot help"]
    }'::jsonb
  ),
  (
    'animal-testing-biomedical-research',
    'Should biomedical research phase out animal testing in favor of non-animal alternatives?',
    'ethics',
    'hard',
    'Animal models have historically enabled vaccines, surgical techniques, and toxicology safety checks, yet millions of sentient animals experience pain or death in laboratories each year. Advances in human organoids, organs-on-a-chip, and computational toxicology are challenging whether animal testing remains scientifically or morally necessary.',
    'Governments and funders should set binding timelines to phase out biomedical animal testing in favor of human-relevant alternatives',
    'Biomedical research must retain animal testing for complex whole-body systems until non-animal models prove equivalent safety',
    '["sentience", "translational failure", "organoids", "whole-organism complexity", "3Rs framework"]'::jsonb,
    '{
      "POSITION_A": [
        "A high share of drugs that pass animal safety and efficacy trials still fail in human clinical trials due to species differences.",
        "Human organ-on-a-chip systems and AI toxicology can model human biology more faithfully while eliminating immense animal suffering.",
        "Binding phase-out targets are necessary to shift funding and regulatory inertia toward validating modern alternatives."
      ],
      "POSITION_B": [
        "Current organoids and simulations cannot yet replicate integrated immune, endocrine, and nervous-system interactions across a living body.",
        "Prematurely banning animal testing risks either stalling lifesaving therapies or exposing human trial volunteers to unpredicted toxicity.",
        "Strict ethical oversight and the 3Rs (reduce, refine, replace) already minimize harm while preserving indispensable safety checks."
      ]
    }'::jsonb,
    '{
      "POSITION_A": [
        "Regulatory timelines that outpace scientific validation could push testing offshore or raise risks for Phase I human volunteers.",
        "Species differences are smaller for certain fundamental physiological pathways like cardiovascular or neural circuits."
      ],
      "POSITION_B": [
        "Voluntary 3Rs guidelines have existed for decades while total research animal use has declined slowly in many fields.",
        "Relying on flawed animal models also causes human harm by discarding promising drugs that fail only in rodents."
      ]
    }'::jsonb,
    '[
      "Roughly 90% of investigational drugs entering human clinical trials fail to gain approval, partly due to poor animal-to-human predictability.",
      "Recent regulatory reforms in the U.S. and EU explicitly permit validated non-animal methods in preclinical drug packages."
    ]'::jsonb,
    '[
      "Moral status of sentient non-human animals",
      "Duty to protect human clinical trial participants and patients awaiting cures"
    ]'::jsonb,
    '{
      "strong_signals": ["weighs translational failure against whole-organism modeling gaps", "distinguishes toxicology screening from basic systems biology"],
      "common_misses": ["claiming organoids already replace every whole-body test", "assuming animal models predict human responses reliably"]
    }'::jsonb
  ),
  (
    'wealth-cap-extreme-inequality',
    'Is placing a democratic ceiling on extreme personal wealth ethically justified?',
    'ethics',
    'hard',
    'Extreme wealth concentration gives a tiny number of individuals outsized influence over media, philanthropy, politics, and capital allocation. Philosophers of "limitarianism" argue that wealth beyond a generous threshold serves no vital human need and threatens democratic equality, while critics argue caps violate property rights and impair long-term innovation.',
    'Democratic societies are ethically justified in capping extreme personal wealth to protect political equality and shared flourishing',
    'Capping personal wealth is ethically unjustified because it violates property liberty and weakens incentives for risky innovation',
    '["limitarianism", "political equality", "capital flight", "property rights", "entrepreneurial risk"]'::jsonb,
    '{
      "POSITION_A": [
        "Extreme fortunes translate directly into disproportionate political lobbying, media ownership, and agenda-setting power that weakens democracy.",
        "Marginal utility of wealth approaches zero at ultra-high levels, whereas redirected resources could eliminate severe deprivation.",
        "No billionaire creates wealth purely alone; fortunes depend on public courts, infrastructure, education, and social stability."
      ],
      "POSITION_B": [
        "Hard wealth caps force founders to liquidate controlling equity in growing companies, disrupting long-term stewardship and job creation.",
        "Confiscatory ceilings punish successful risk-taking and trigger capital flight and avoidance rather than broad prosperity.",
        "Democratic integrity is better protected through campaign-finance reform and antitrust enforcement than arbitrary personal caps."
      ]
    }'::jsonb,
    '{
      "POSITION_A": [
        "Valuing illiquid private equity annually to enforce a strict ceiling creates severe administrative and market-distortion challenges.",
        "Focusing on caps rather than growth can shrink the overall economic pie if poorly designed."
      ],
      "POSITION_B": [
        "Campaign-finance rules have repeatedly proven porous when actors command tens of billions in private resources.",
        "High marginal thresholds still leave enormous material incentives far beyond what any household could consume."
      ]
    }'::jsonb,
    '[
      "Most billionaire net worth consists of unrealized corporate equity rather than liquid cash balances.",
      "Historical top marginal income tax rates in several Western democracies exceeded 70% during mid-20th-century growth periods."
    ]'::jsonb,
    '[
      "Distributive justice and equal democratic citizenship",
      "Individual liberty and legitimate entitlement to fruits of enterprise"
    ]'::jsonb,
    '{
      "strong_signals": ["distinguishes liquid income from illiquid founder equity", "evaluates alternative remedies like antitrust and campaign reform"],
      "common_misses": ["assuming billionaires hold net worth as cash in bank vaults", "ignoring how extreme wealth influences democratic institutions"]
    }'::jsonb
  ),
  (
    'public-shaming-online-accountability',
    'Does online public shaming do more harm than good for social accountability?',
    'ethics',
    'medium',
    'Social media allows ordinary citizens to expose misconduct, fraud, or abuse that formal institutions ignore or move too slowly to address. At the same time, viral outrage mobs frequently operate without due process, inflict disproportionate lifelong penalties, and occasionally target innocent bystanders.',
    'Online public shaming does more harm than good because it replaces proportionate justice with unaccountable mob punishment',
    'Online public shaming remains a vital accountability tool when formal institutions fail to check power or misconduct',
    '["proportionality", "due process", "asymmetric power", "chilling effect", "viral amplification"]'::jsonb,
    '{
      "POSITION_A": [
        "Viral pile-ons rarely match punishment to the offense, destroying livelihoods and mental health permanently over fleeting mistakes.",
        "Online crowds lack fact-checking and due process, leading to recurring cases of mistaken identity and out-of-context clips.",
        "Fear of viral ruin chills candid dialogue and incentivizes performative conformity over genuine moral growth."
      ],
      "POSITION_B": [
        "Historically, marginalized individuals and whistleblowers have had little recourse against powerful figures without public pressure.",
        "Visible reputational consequences deter everyday misconduct and push slow institutions to enact real reforms.",
        "Social norms have always been enforced partly through community disapproval; online visibility merely widens the town square."
      ]
    }'::jsonb,
    '{
      "POSITION_A": [
        "Calling for quiet institutional channels ignores how often HR departments, regulators, or courts protect high-status offenders.",
        "Not all online criticism is a harassment mob; documented consumer or civic boycotts can be proportionate."
      ],
      "POSITION_B": [
        "Unlike a local town square, internet shaming is permanent, global, algorithmically amplified, and offers almost no path to redemption.",
        "Most viral shaming targets relatively powerless private individuals rather than entrenched elites."
      ]
    }'::jsonb,
    '[
      "Search engine indexing preserves viral incidents indefinitely, outlasting formal retractions or apologies.",
      "Public pressure campaigns have prompted corporate policy reversals and reopened stalled investigations."
    ]'::jsonb,
    '[
      "Proportionate justice and the possibility of moral redemption",
      "Voice and collective defense for people lacking institutional power"
    ]'::jsonb,
    '{
      "strong_signals": ["distinguishes punching up at institutions from piling onto private individuals", "addresses permanence and absence of redemption"],
      "common_misses": ["treating all public criticism as equivalent to doxxing", "ignoring documented cases of mistaken-identity viral mobs"]
    }'::jsonb
  ),

  -- =========================================================================
  -- WORK (5)
  -- =========================================================================
  (
    'pay-transparency-job-postings',
    'Should employers be legally required to publish salary ranges on all job postings?',
    'work',
    'easy',
    'Historically, compensation was disclosed only late in hiring interviews, giving employers an informational edge and making pay gaps harder to detect. Pay transparency laws require employers to post realistic salary bands upfront, sparking debate over equity gains versus wage compression and rigid hiring.',
    'Employers should be legally required to include good-faith salary ranges on every job posting',
    'Salary disclosure should remain voluntary so employers retain flexibility to tailor offers to unique candidates',
    '["information asymmetry", "pay equity", "wage compression", "hiring efficiency", "range gaming"]'::jsonb,
    '{
      "POSITION_A": [
        "Upfront salary ranges narrow gender and racial pay gaps by reducing reliance on biased negotiation dynamics.",
        "Posting compensation saves both applicants and recruiters weeks of wasted interviews over mismatched expectations.",
        "Open price signals make labor markets more competitive and efficient, just like transparent pricing in other markets."
      ],
      "POSITION_B": [
        "Public salary ranges can reveal sensitive compensation strategies to competitors and spark internal morale friction.",
        "Employers often respond by listing absurdly wide ranges or flattening top-performer pay to avoid disputes.",
        "Small businesses hiring hybrid roles may not know the exact seniority or budget until meeting specific candidates."
      ]
    }'::jsonb,
    '{
      "POSITION_A": [
        "Without enforcement against overly wide ranges, compliance can become performative theater.",
        "Some studies suggest transparency can slightly compress top-end raises as firms standardize bands."
      ],
      "POSITION_B": [
        "If internal morale collapses when employees see market rates, that points to unfair legacy pay rather than a flaw in transparency.",
        "Laws can allow narrower exceptions or multi-level bands without hiding pay altogether."
      ]
    }'::jsonb,
    '[
      "Multiple U.S. states and the EU Pay Transparency Directive mandate upfront pay-range disclosures.",
      "Empirical studies of pay transparency mandates generally observe smaller gender pay gaps alongside modest pay compression."
    ]'::jsonb,
    '[
      "Fairness and non-discrimination in compensation",
      "Freedom of contract and operational flexibility for small employers"
    ]'::jsonb,
    '{
      "strong_signals": ["addresses wage compression and overly wide range gaming", "weighs small-business flexibility against labor-market efficiency"],
      "common_misses": ["assuming transparency automatically raises every worker''s pay", "ignoring time wasted in opaque interview pipelines"]
    }'::jsonb
  ),
  (
    'non-compete-clauses-employment',
    'Should non-compete clauses in employment contracts be banned across most industries?',
    'work',
    'medium',
    'Non-compete agreements restrict workers from joining competitors or launching rival startups for a period after leaving an employer. Originally justified for senior executives privy to trade secrets, they have spread widely into middle-income and service roles, raising debates over worker mobility versus employer training and IP protection.',
    'Non-compete clauses should be broadly banned so workers can freely change jobs and launch competing businesses',
    'Narrowly tailored non-compete clauses should remain enforceable to protect employer trade secrets and training investments',
    '["labor mobility", "trade secrets", "innovation spillovers", "bargaining power", "non-disclosure alternatives"]'::jsonb,
    '{
      "POSITION_A": [
        "Restricting workers from practicing their profession suppresses wages, traps employees in poor workplaces, and stifles startup formation.",
        "Regions that refuse to enforce non-competes, such as California, demonstrate thriving innovation ecosystems driven by talent circulation.",
        "Legitimate proprietary assets can already be protected via non-disclosure agreements and trade-secret law."
      ],
      "POSITION_B": [
        "Non-disclosure agreements are notoriously hard to police once an employee joins a direct rival knowing confidential roadmaps.",
        "Without reasonable post-employment protection, firms invest less in expensive specialized training and client introductions.",
        "Targeted rules—such as high salary thresholds or paid garden leave—prevent abuse without stripping legitimate protections."
      ]
    }'::jsonb,
    '{
      "POSITION_A": [
        "Eliminating non-competes completely may push companies to silo knowledge internally or rely more heavily on litigation over trade secrets.",
        "Selling a business often depends on an enforceable non-compete so the seller cannot immediately poach customers."
      ],
      "POSITION_B": [
        "In practice, even legally unenforceable non-competes exert a powerful chilling effect on workers who cannot afford legal counsel.",
        "Paid garden leave solves employer concerns fairly, whereas unpaid restrictions shift the entire burden onto workers."
      ]
    }'::jsonb,
    '[
      "California has declined to enforce most employee non-compete clauses since the 19th century.",
      "Economic research links stricter non-compete enforcement with lower job mobility and slower wage growth."
    ]'::jsonb,
    '[
      "Right to earn a livelihood in one''s trained field",
      "Fair protection of business investments and confidential work"
    ]'::jsonb,
    '{
      "strong_signals": ["compares NDAs and paid garden leave against unpaid non-competes", "distinguishes routine workers from business-sale or executive contexts"],
      "common_misses": ["assuming banning non-competes legalizes stealing trade secrets", "treating all non-competes as applying only to CEOs"]
    }'::jsonb
  ),
  (
    'universal-basic-income-ai-automation',
    'Should governments introduce a universal basic income to buffer AI job displacement?',
    'work',
    'hard',
    'Rapid advances in generative AI and robotics have renewed debate over whether labor markets will create enough well-paying jobs to offset displaced cognitive and routine work. Universal Basic Income (UBI) would pay every adult an unconditional cash floor, contrasting with targeted welfare, retraining, or job-guarantee programs.',
    'Governments should phase in a universal basic income to guarantee economic security amid AI-driven disruption',
    'Governments should invest in targeted safety nets and reskilling rather than an expensive universal cash payout',
    '["automation displacement", "fiscal sustainability", "targeted vs universal", "inflation risk", "dignity of work"]'::jsonb,
    '{
      "POSITION_A": [
        "Unconditional cash eliminates bureaucratic traps that penalize workers for taking part-time gigs, retraining, or caregiving.",
        "Universal benefits enjoy stronger durable political support and zero stigma compared to narrow means-tested programs.",
        "If AI concentrates productivity gains in capital owners, a shared dividend prevents severe demand collapse and social instability."
      ],
      "POSITION_B": [
        "A meaningful universal payout to every citizen is fiscally enormous, risking steep tax hikes, inflation, or cuts to targeted aid for the neediest.",
        "Past technological waves restructured tasks rather than eliminating work; targeted retraining and wage insurance address actual displacement faster.",
        "Cash alone cannot replace the social identity, community, and purpose many people derive from meaningful employment."
      ]
    }'::jsonb,
    '{
      "POSITION_A": [
        "Small-scale UBI pilots cannot fully test macroeconomic inflation or long-term tax-base effects of a permanent national program.",
        "If UBI replaces specialized disability or housing supports, vulnerable households could end up worse off."
      ],
      "POSITION_B": [
        "Traditional retraining programs have historically struggled with low placement rates for mid-career displaced workers.",
        "Progressive taxation claws back net transfers from high earners, making the net fiscal cost far smaller than the headline gross figure."
      ]
    }'::jsonb,
    '[
      "Pilot cash-transfer studies in several countries generally find improved mental health and stable employment rather than mass workforce exit.",
      "Distinguishing gross program cost from net redistribution after progressive taxes changes fiscal estimates substantially."
    ]'::jsonb,
    '[
      "Shared stewardship of collective technological wealth",
      "Dignity of livelihood versus fiscal fairness to taxpayers"
    ]'::jsonb,
    '{
      "strong_signals": ["distinguishes gross vs net fiscal cost", "engages macroeconomic limitations of small cash-transfer pilots"],
      "common_misses": ["assuming AI guarantees 100% permanent mass unemployment", "ignoring existing safety-net replacement trade-offs"]
    }'::jsonb
  ),
  (
    'right-to-disconnect-after-hours',
    'Should workers have a statutory right to disconnect from work messages after hours?',
    'work',
    'easy',
    'Smartphones and instant chat tools have blurred the boundary between paid shifts and personal time, creating an "always-on" expectation in many salaried and remote jobs. Several countries have passed laws granting employees the legal right to ignore work emails and calls outside contracted hours without penalty.',
    'Workers should have a statutory right to ignore work communications outside contracted hours without retaliation',
    'Work communication norms should be set by teams rather than rigid laws that hamper flexible and global schedules',
    '["always-on culture", "burnout", "asynchronous flexibility", "global teams", "managerial norms"]'::jsonb,
    '{
      "POSITION_A": [
        "Unpaid after-hours availability drives chronic burnout, sleep loss, and hidden wage theft for salaried staff.",
        "Without legal backing, informal team agreements collapse whenever ambitious peers or anxious managers expect instant replies.",
        "Clear downtime rules encourage better planning during working hours rather than last-minute evening fire drills."
      ],
      "POSITION_B": [
        "Rigid cutoff laws penalize flexible workers—such as working parents—who prefer taking afternoon breaks and finishing emails at night.",
        "Global teams spanning time zones rely on asynchronous messaging that becomes cumbersome under statutory blackouts.",
        "Enforcement is hard to calibrate across startups, emergency operations, and client-service professions."
      ]
    }'::jsonb,
    '{
      "POSITION_A": [
        "Statutory rules rarely prevent subtle promotion penalties against employees who formally invoke the right.",
        "Blanket bans on sending messages can impede asynchronous workflows across continents."
      ],
      "POSITION_B": [
        "Well-drafted right-to-disconnect laws protect the right not to respond until one''s next shift, rather than banning asynchronous sending.",
        "Self-regulation has largely failed to curb boundary creep over the past fifteen years."
      ]
    }'::jsonb,
    '[
      "Countries including France, Portugal, Belgium, and Australia have adopted varying statutory right-to-disconnect frameworks.",
      "Most modern laws carve out reasonable exceptions for genuine emergencies and senior on-call roles."
    ]'::jsonb,
    '[
      "Protection of personal and family time from creeping workplace demands",
      "Autonomy to choose flexible non-standard schedules"
    ]'::jsonb,
    '{
      "strong_signals": ["distinguishes prohibiting sending from protecting the right not to reply", "considers working-parent flexibility and global time zones"],
      "common_misses": ["assuming the law bans emergency on-call responders", "ignoring subtle cultural retaliation in promotions"]
    }'::jsonb
  ),
  (
    'performance-bonuses-vs-flat-team-pay',
    'Do individual performance bonuses improve workplace quality more than shared team pay?',
    'work',
    'medium',
    'Organizations frequently tie pay raises and bonuses to individual performance ratings to reward high contributors. Critics argue individual incentives work well only for measurable solo tasks and backfire in complex knowledge work by undermining collaboration, encouraging metric gaming, and rewarding visibility over quiet teamwork.',
    'Individual performance bonuses motivate excellence and fairly reward top contributors over free-riders',
    'Shared team-based pay fosters deeper collaboration and avoids the metric gaming of individual bonuses',
    '["Goodhart''s Law", "free-rider problem", "psychological safety", "knowledge work", "attribution bias"]'::jsonb,
    '{
      "POSITION_A": [
        "High performers leave or disengage when flat pay rewards exceptional output and bare-minimum effort identically.",
        "Clear individual targets create accountability and help organizations retain rare specialized talent.",
        "Team-only bonuses can breed resentment when a few members carry chronically underperforming peers."
      ],
      "POSITION_B": [
        "In complex team projects, individual contribution is nearly impossible to isolate objectively, turning bonuses into office politics.",
        "Individual rankings discourage mentoring, code reviews, and sharing credit because peers become direct rivals for a fixed bonus pool.",
        "Shared profit- or team-level rewards align everyone around real customer outcomes instead of easily gamed personal KPIs."
      ]
    }'::jsonb,
    '{
      "POSITION_A": [
        "When bonuses are tied to narrow metrics, employees optimize the metric at the expense of long-term quality (Goodhart''s Law).",
        "Bias in subjective manager ratings often distorts who gets labeled a top performer."
      ],
      "POSITION_B": [
        "Pure team pay can mask persistent free-riding unless managers address underperformance directly through coaching or role fit.",
        "Sales or solo-craft roles with clear attribution often see genuine productivity gains under individual incentives."
      ]
    }'::jsonb,
    '[
      "Behavioral economics experiments show high-stakes individual bonuses can impair performance on creative, non-routine cognitive tasks.",
      "Many high-performing tech and consulting firms use hybrid structures combining high base pay with company-wide profit sharing."
    ]'::jsonb,
    '[
      "Fair recognition of individual effort versus collective solidarity",
      "Avoiding corrosive workplace competition"
    ]'::jsonb,
    '{
      "strong_signals": ["distinguishes routine measurable solo tasks from interdependent creative work", "engages both Goodhart''s Law and the free-rider problem"],
      "common_misses": ["treating base-pay progression and spot bonuses as identical", "ignoring how fixed bonus pools create zero-sum rivalry"]
    }'::jsonb
  ),

  -- =========================================================================
  -- SOCIETY (5)
  -- =========================================================================
  (
    'congestion-pricing-urban-traffic',
    'Should major cities implement congestion pricing to fund public transit?',
    'society',
    'medium',
    'Traffic gridlock costs major metropolitan areas billions in lost time, air pollution, and delayed emergency vehicles. Congestion pricing charges drivers a variable fee to enter busy downtown zones during peak hours, channeling revenue into buses, subways, and safer streets, though commuters from transit-poor suburbs warn of regressive financial burdens.',
    'Major cities should adopt congestion pricing to cut gridlock, improve air quality, and fund reliable public transit',
    'Congestion pricing unfairly penalizes working commuters who lack viable transit alternatives and hurts local commerce',
    '["negative externalities", "regressive taxation", "transit equity", "dedicated revenue", "modal shift"]'::jsonb,
    '{
      "POSITION_A": [
        "Pricing peak road space internalizes real pollution and delay costs that drivers currently impose on everyone else, including bus riders.",
        "Cities like London, Stockholm, and Singapore saw immediate drops in traffic, faster bus speeds, and cleaner urban air.",
        "Dedicated toll revenue funds transit expansions that benefit lower-income residents, who rely disproportionately on public transit."
      ],
      "POSITION_B": [
        "Flat entry tolls act as a regressive tax on tradespeople, shift workers, and outer-ring commuters with no realistic rail option.",
        "Adding fees before transit service is actually improved traps drivers into paying more without receiving better alternatives.",
        "Higher delivery and visitor costs can push shoppers and small businesses away from central commercial districts."
      ]
    }'::jsonb,
    '{
      "POSITION_A": [
        "Public support often collapses if toll revenues are diverted to general budgets instead of visibly improving transit reliability.",
        "Boundary neighborhoods just outside the toll zone can experience spillover parking and traffic."
      ],
      "POSITION_B": [
        "Targeted exemptions, low-income credits, and off-peak discounts directly mitigate regressivity for essential commuters.",
        "In Stockholm, public approval rose sharply above 65% once residents experienced faster commutes and quieter streets."
      ]
    }'::jsonb,
    '[
      "Stockholm''s congestion charge reduced central traffic by roughly 20% and was approved by voters in a post-trial referendum.",
      "In most dense metro areas, downtown car commuters have higher median incomes than public-transit commuters."
    ]'::jsonb,
    '[
      "Fairness between urban residents breathing exhaust and suburban commuters",
      "Equitable access to public road space"
    ]'::jsonb,
    '{
      "strong_signals": ["engages regressivity vs transit-rider demographics", "addresses sequencing (improving transit before or alongside tolls)"],
      "common_misses": ["assuming all drivers are wealthy or all drivers are working-class", "ignoring freight and service-vehicle exceptions"]
    }'::jsonb
  ),
  (
    'compulsory-voting-democracies',
    'Should democratic nations make voting in national elections compulsory?',
    'society',
    'medium',
    'Voter turnout in voluntary democracies often falls well below 65%, skewing representation toward older, wealthier, and more partisan citizens. Countries such as Australia and Belgium legally require eligible adults to cast a ballot (usually with a small fine for abstaining without valid reason), sparking debate over civic duty versus freedom not to participate.',
    'Democracies should adopt compulsory voting (with a formal abstention option) to guarantee equal representation',
    'Voting should remain voluntary because the freedom to abstain is an essential component of political expression',
    '["civic duty", "turnout skew", "freedom of expression", "donkey voting", "polarizing mobilization"]'::jsonb,
    '{
      "POSITION_A": [
        "Near-universal turnout forces parties to appeal to the broad electorate rather than catering only to wealthy or hyper-partisan bases.",
        "Treating voting like jury duty or taxation reinforces equal citizenship and encourages governments to make ballot access effortless.",
        "Allowing a blank or ''none of the above'' ballot preserves dissent while separating principled protest from apathy or barriers."
      ],
      "POSITION_B": [
        "In a free society, choosing not to participate in an election is itself a legitimate form of political speech.",
        "Compelling uninterested citizens to the polls increases random or uninformed ''donkey voting'' rather than genuine civic engagement.",
        "Fines for non-voting fall most heavily on low-income, transient, or disaffected citizens."
      ]
    }'::jsonb,
    '{
      "POSITION_A": [
        "Compulsory voting without accessible polling hours, weekend voting, or automatic registration can penalize working voters unfairly.",
        "Higher turnout alone does not guarantee deeper policy literacy."
      ],
      "POSITION_B": [
        "Empirical research from Australia shows compulsory voting prompts modest increases in civic awareness and lowers extreme campaign rhetoric.",
        "Fines can be tiny and easily waived for reasonable excuses, functioning mainly as a civic norm."
      ]
    }'::jsonb,
    '[
      "Australia maintains turnout near 90% under compulsory voting paired with Saturday elections and accessible polling places.",
      "Voluntary-voting nations frequently exhibit a 20-to-30 percentage point turnout gap between highest and lowest income quintiles."
    ]'::jsonb,
    '[
      "Positive civic obligation versus negative individual liberty",
      "Legitimacy of democratic mandates"
    ]'::jsonb,
    '{
      "strong_signals": ["addresses blank-ballot/abstention options cleanly", "connects compulsory voting to ballot-access infrastructure"],
      "common_misses": ["assuming compulsory voting forces choosing a candidate rather than turning up", "ignoring how turnout skew shapes public policy"]
    }'::jsonb
  ),
  (
    'cashless-society-public-policy',
    'Should businesses be legally required to continue accepting physical cash?',
    'society',
    'easy',
    'Tap-to-pay cards and mobile wallets speed up checkout lines, reduce cash-handling theft, and simplify bookkeeping. As more cafes, stadiums, and transit agencies go cashless, policymakers face growing concern about unbanked households, privacy, network outages, and older adults who depend on physical currency.',
    'Retail businesses should be legally required to accept physical cash to ensure financial inclusion, privacy, and resilience',
    'Businesses should remain free to go cashless to lower theft, hygiene, and operating costs as digital payments mature',
    '["financial inclusion", "payment privacy", "systemic resilience", "small-business overhead", "unbanked populations"]'::jsonb,
    '{
      "POSITION_A": [
        "Millions of unbanked, elderly, undocumented, and domestic-abuse-survivor citizens depend on cash for basic participation in daily life.",
        "Physical cash is the only payment rail that works cleanly during power grids failures, cyberattacks, or card-network outages.",
        "Cash protects everyday transactional privacy from commercial data brokers and payment-processor surcharges."
      ],
      "POSITION_B": [
        "Cash handling exposes retail staff to robbery risk and adds substantial labor, armored-transport, and accounting costs for small shops.",
        "Forcing cash acceptance slows modern automated kiosks and increases fraud or tax-evasion leakage in the informal economy.",
        "Expanding free basic bank accounts and instant public digital rails solves inclusion better than mandating legacy paper money."
      ]
    }'::jsonb,
    '{
      "POSITION_A": [
        "Strict mandates can burden tiny micro-businesses or unattended transit/parking kiosks unless reasonable exemptions apply.",
        "High-value cash transactions do facilitate underground tax evasion and illicit markets."
      ],
      "POSITION_B": [
        "Even countries with near-universal banking like Sweden have walked back full cashlessness due to cyber-resilience and emergency readiness concerns.",
        "Private card networks charge merchants recurring percentage fees that ultimately raise consumer prices."
      ]
    }'::jsonb,
    '[
      "Cities including New York, Philadelphia, and San Francisco, as well as Norway and Sweden''s central banks, have enacted or strengthened cash-acceptance protections.",
      "Payment card interchange fees typically take 1.5% to 3% of retail transaction value."
    ]'::jsonb,
    '[
      "Equal civic participation regardless of banking status",
      "Privacy in mundane daily life versus commercial autonomy"
    ]'::jsonb,
    '{
      "strong_signals": ["raises emergency/network-outage resilience alongside financial inclusion", "acknowledges retail robbery and small-business overhead"],
      "common_misses": ["treating cash mandates as banning digital payments", "ignoring card interchange fees or unmanned kiosk edge cases"]
    }'::jsonb
  ),
  (
    'short-term-rentals-housing-limits',
    'Should cities strictly cap short-term vacation rentals to protect housing affordability?',
    'society',
    'medium',
    'Home-sharing platforms let homeowners earn supplemental income and give travelers flexible neighborhood lodging. In high-demand cities, however, investor-owned short-term rentals can remove apartments from the long-term residential pool, raising rents and transforming residential blocks into transient tourist zones.',
    'Cities should strictly cap commercial short-term rentals to preserve long-term housing supply and neighborhood stability',
    'Cities should expand housing construction rather than restricting property owners from offering short-term rentals',
    '["housing supply", "investor conversion", "property rights", "tourism economics", "zoning reform"]'::jsonb,
    '{
      "POSITION_A": [
        "Converting whole residential apartments into year-round mini-hotels directly shrinks long-term rental inventory and bids up local rents.",
        "High concentrations of transient guests erode neighborhood cohesion, school enrollment, and quiet residential living.",
        "Allowing primary-residence room-sharing while banning absentee commercial listings protects ordinary hosts without hollowing out housing."
      ],
      "POSITION_B": [
        "Short-term rentals typically represent a tiny fraction of total housing stock; chronic under-building and restrictive zoning drive high rents.",
        "Strict caps hurt middle-class homeowners who rely on seasonal rental income to pay mortgages and property taxes.",
        "Reducing lodging supply drives up hotel prices and cuts tourist spending at neighborhood restaurants and shops."
      ]
    }'::jsonb,
    '{
      "POSITION_A": [
        "Even after strict bans in cities like New York, overall rents kept rising because underlying housing construction remained constrained.",
        "Aggressive enforcement requires costly municipal registries and can push listings onto informal channels."
      ],
      "POSITION_B": [
        "Even if short-term rentals are a small share citywide, they cluster intensely in specific historic and central neighborhoods where impacts are acute.",
        "New housing construction takes years to deliver, whereas curbing commercial conversions yields immediate relief."
      ]
    }'::jsonb,
    '[
      "Empirical studies across U.S. and European cities link higher short-term rental density to modest but measurable increases in local rents and home prices.",
      "Cities such as Barcelona, New York, and Amsterdam enforce strict licensing or primary-residence limits."
    ]'::jsonb,
    '[
      "Housing as a community necessity versus private property income rights",
      "Balancing visitor economies with resident displacement"
    ]'::jsonb,
    '{
      "strong_signals": ["distinguishes primary-residence sharing from absentee investor portfolios", "weighs short-term relief against long-term zoning supply"],
      "common_misses": ["blaming short-term rentals for 100% of housing inflation", "ignoring localized neighborhood clustering effects"]
    }'::jsonb
  ),
  (
    'national-civic-service-year',
    'Should young adults complete a mandatory year of paid civilian or community service?',
    'society',
    'hard',
    'Faced with rising social polarization, declining civic trust, and staffing shortages in eldercare, tutoring, and environmental restoration, some policymakers propose a universal paid service year for 18-to-21-year-olds. Critics argue mandatory labor infringes individual liberty, delays education or careers, and costs billions to administer effectively.',
    'Nations should institute a universal, paid year of civilian community service to rebuild social cohesion and public capacity',
    'National service should remain strictly voluntary because compulsory labor infringes personal liberty and distorts career paths',
    '["social capital", "compulsory labor", "opportunity cost", "cross-class mixing", "fiscal administration"]'::jsonb,
    '{
      "POSITION_A": [
        "Mixing young adults from different regions and income brackets on shared local projects counters polarization and builds lasting civic trust.",
        "Paid civilian corps can tackle urgent under-staffed needs in tutoring, disaster resilience, conservation, and eldercare.",
        "A structured bridge year before university or work helps young adults develop practical teamwork skills and direction."
      ],
      "POSITION_B": [
        "Compelling peaceful citizens into state-directed labor violates personal autonomy and amounts to a hidden tax on the young.",
        "Delaying entry into higher education or trades by a year reduces lifetime earnings and burdens youth supporting families.",
        "Managing millions of conscripted placements creates massive bureaucracy and risks make-work assignments that displace paid union jobs."
      ]
    }'::jsonb,
    '{
      "POSITION_A": [
        "Without rigorous design, wealthier youth often secure prestigious urban placements while lower-income peers get menial roles.",
        "High administrative costs could instead fund well-paid voluntary fellowships with higher participant motivation."
      ],
      "POSITION_B": [
        "Purely voluntary programs disproportionately attract already-privileged youth, failing to achieve cross-class social mixing.",
        "Democracies already impose universal civic duties like compulsory schooling and jury service."
      ]
    }'::jsonb,
    '[
      "Several European nations operate universal military or civilian alternative service models, while others run large voluntary youth corps.",
      "Longitudinal studies of mixed-background service programs report lasting gains in civic participation and cross-group empathy."
    ]'::jsonb,
    '[
      "Shared civic responsibility versus individual self-determination",
      "Fairness of imposing universal duties exclusively on younger generations"
    ]'::jsonb,
    '{
      "strong_signals": ["addresses job displacement and placement-equity risks", "compares mandatory service with well-funded voluntary incentives"],
      "common_misses": ["conflating civilian service exclusively with military conscription", "ignoring the opportunity cost for youth supporting families"]
    }'::jsonb
  ),

  -- =========================================================================
  -- PHILOSOPHY (5)
  -- =========================================================================
  (
    'moral-responsibility-without-free-will',
    'Can society justify moral blame and praise if human choices are shaped by prior causes?',
    'philosophy',
    'hard',
    'Neuroscience, genetics, and social psychology show that human preferences, impulse control, and reasoning are deeply shaped by biology and upbringing—factors no one chose. Hard determinists argue this undermines retributive blame, whereas compatibilists contend that moral responsibility depends on acting from one''s own reasons and values, not on escaping causality.',
    'Moral responsibility remains justified because acting voluntarily from one''s own values—not uncaused randomness—is what matters',
    'True moral blame and retributive desert cannot be justified if every choice traces back to unchosen causes',
    '["compatibilism", "hard determinism", "retributive justice", "reactive attitudes", "rehabilitation"]'::jsonb,
    '{
      "POSITION_A": [
        "Moral accountability distinguishes voluntary, reason-responsive actions from coerced or impaired ones, which remains meaningful inside a causal world.",
        "If choices were truly uncaused and random, people would have less control over their actions, not more.",
        "Praise and blame are indispensable social practices that actively shape future intentions and reinforce ethical character."
      ],
      "POSITION_B": [
        "Because no one chooses their genes, early environment, or brain wiring, ultimately deserving retributive suffering is logically incoherent.",
        "Recognizing causal luck fosters deeper compassion and shifts justice from vengeance toward prevention and rehabilitation.",
        "Society can still restrain dangerous behavior—just as we quarantine disease—without pretending wrongdoers authored themselves from nothing."
      ]
    }'::jsonb,
    '{
      "POSITION_A": [
        "Forward-looking deterrence explains why praise and blame are useful, but still struggles to justify backward-looking retributive desert.",
        "Defining exactly when someone is ''reason-responsive'' enough to blame remains philosophically contested."
      ],
      "POSITION_B": [
        "Abandoning moral responsibility risks eroding human dignity, agency, and genuine gratitude alongside blame.",
        "Purely preventative quarantine models can become dehumanizing if stripped of desert-based proportionality limits."
      ]
    }'::jsonb,
    '[
      "Surveys of professional philosophers find compatibilism to be the most widely held view on free will.",
      "Criminal justice systems increasingly integrate neurodevelopmental and trauma evidence when assessing culpability."
    ]'::jsonb,
    '[
      "Fairness of punishment and human agency",
      "Compassion versus accountability in civic life"
    ]'::jsonb,
    '{
      "strong_signals": ["distinguishes retributive desert from forward-looking deterrence/rehabilitation", "engages compatibilist vs hard-determinist definitions cleanly"],
      "common_misses": ["confusing determinism with fatalism (choices still cause outcomes)", "assuming rejecting retributive blame means freeing dangerous offenders"]
    }'::jsonb
  ),
  (
    'happiness-vs-meaningful-struggle',
    'Is a good life defined more by meaningful struggle than by maximizing happiness?',
    'philosophy',
    'easy',
    'Philosophers and psychologists distinguish hedonic well-being (pleasure, comfort, low distress) from eudaimonic meaning (purpose, growth, devotion to worthwhile commitments). Many deeply valued pursuits—parenthood, creative mastery, civic reform—often reduce short-term comfort while elevating long-term sense of purpose.',
    'A genuinely good life is defined primarily by pursuing meaningful, demanding commitments even at the cost of comfort',
    'Sustained happiness and freedom from needless suffering are the truer foundation of a good life',
    '["hedonic vs eudaimonic", "experience machine", "suffering glorification", "purpose", "well-being"]'::jsonb,
    '{
      "POSITION_A": [
        "Thought experiments like Robert Nozick''s experience machine show most people reject effortless pleasure detached from real achievement and relationships.",
        "Struggle toward worthy goals builds resilience, self-knowledge, and contributions that outlast fleeting mood states.",
        "Chasing happiness directly often proves self-defeating, whereas joy emerges naturally as a byproduct of meaningful engagement."
      ],
      "POSITION_B": [
        "Romanticizing struggle risks glorifying preventable hardship, burnout, and exploitative systems that deny ordinary people peace.",
        "Simple everyday joy, warmth, and tranquility are intrinsically valuable even without grand ambitions or suffering.",
        "Chronic misery undermines a person''s capacity to care for others or sustain meaningful projects anyway."
      ]
    }'::jsonb,
    '{
      "POSITION_A": [
        "History shows people can dedicate themselves fiercely to harmful or fanatical causes that feel ''meaningful'' while causing great misery.",
        "Struggle has no intrinsic moral value when it stems from poverty, illness, or injustice."
      ],
      "POSITION_B": [
        "Purely hedonic comfort often drifts into stagnation and quiet alienation over decades.",
        "Reducing a good life to positive feelings cannot explain why humans knowingly choose hard sacrifices for loved ones."
      ]
    }'::jsonb,
    '[
      "Psychological studies frequently find that parents report lower day-to-day hedonic pleasure during early child-rearing alongside higher life meaning.",
      "Aristotle''s concept of eudaimonia centered flourishing on virtuous activity rather than passive pleasure."
    ]'::jsonb,
    '[
      "What makes human lives worth living",
      "Avoiding both shallow hedonism and toxic glorification of suffering"
    ]'::jsonb,
    '{
      "strong_signals": ["distinguishes chosen purposeful challenge from unchosen hardship", "notes that meaning alone can attach to harmful ideologies"],
      "common_misses": ["equating happiness purely with shallow indulgence", "assuming struggle is automatically ennobling"]
    }'::jsonb
  ),
  (
    'moral-progress-inevitable-or-fragile',
    'Does human history show genuine moral progress rather than mere technological change?',
    'philosophy',
    'medium',
    'Over recent centuries, formal slavery was outlawed globally, legal rights expanded for women and minorities, and extreme material poverty declined sharply. Skeptics counter that the same era produced industrial warfare, genocides, ecological destruction, and new forms of surveillance—arguing human nature has stayed constant while tools merely scaled.',
    'Human history demonstrates genuine moral progress through expanding circles of rights and legal accountability',
    'Apparent moral progress is mostly technological and economic convenience masking unchanged human tribalism and new harms',
    '["expanding moral circle", "industrialized harm", "moral regression", "institutional norms", "ecological ethics"]'::jsonb,
    '{
      "POSITION_A": [
        "The formal abolition of chattel slavery, expansion of universal suffrage, and codification of human rights reflect real shifts in moral consensus.",
        "Violence per capita and judicial torture have declined markedly across centuries as norms of equal dignity took root.",
        "Even when norms are violated today, the fact that perpetrators feel forced to conceal atrocities shows the moral baseline has risen."
      ],
      "POSITION_B": [
        "Twentieth-century industrialized genocides, nuclear brinkmanship, and ongoing ecological devastation show moral restraint lags far behind technical power.",
        "Modern supply chains and factory farming often outsource exploitation out of sight rather than eliminating moral callousness.",
        "Rights gained in periods of economic abundance rapidly erode under scarcity, showing progress is fragile and reversible rather than settled."
      ]
    }'::jsonb,
    '{
      "POSITION_A": [
        "Measuring progress mainly by Western legal charters can overlook colonial violence and ecological costs borne elsewhere.",
        "Moral baselines can regress sharply within a single generation."
      ],
      "POSITION_B": [
        "Fragility does not mean non-existence: real moral achievements remain genuine even if they require continuous defense.",
        "Public outrage over hidden supply-chain harms itself reflects moral expectations almost unimaginable centuries ago."
      ]
    }'::jsonb,
    '[
      "Universal legal abolition of chattel slavery occurred only in the 19th and 20th centuries after millennia of global acceptance.",
      "Philosopher Peter Singer popularized the ''expanding moral circle'' metaphor to describe widening empathy beyond immediate kin."
    ]'::jsonb,
    '[
      "Whether humanity can govern accelerating technological power ethically",
      "Guarding against both naive optimism and paralyzing cynicism"
    ]'::jsonb,
    '{
      "strong_signals": ["distinguishes genuine progress from inevitable/irreversible progress", "weighs institutional rights gains against outsourced or ecological harms"],
      "common_misses": ["conflating higher living standards automatically with moral character", "ignoring pre-modern baselines of routine brutality"]
    }'::jsonb
  ),
  (
    'privacy-intrinsic-right-or-instrumental',
    'Is personal privacy valuable even for someone who has nothing illegal to hide?',
    'philosophy',
    'medium',
    'As ubiquitous sensors, analytics, and behavioral profiling become routine, a recurring refrain holds that law-abiding citizens have nothing to fear from surveillance. Privacy scholars respond that privacy is not merely secrecy for wrongdoing, but the social boundary required for autonomy, intimacy, experimentation, and democratic dissent.',
    'Personal privacy is an intrinsic condition for human autonomy, intimacy, and free thought—even for completely law-abiding people',
    'Privacy is primarily an instrumental safeguard that can reasonably be traded away when oversight brings clear safety or convenience',
    '["panopticon effect", "informational asymmetry", "context collapse", "chilling effect", "security trade-offs"]'::jsonb,
    '{
      "POSITION_A": [
        "Constant observation alters human behavior (the panopticon effect), suppressing eccentric ideas, honest self-exploration, and political dissent.",
        "Privacy governs selective intimacy: sharing medical, financial, or emotional vulnerabilities with loved ones rather than strangers or insurers.",
        "Laws and regimes change over time; harmless data collected legally today can be weaponized under future rules or breaches."
      ],
      "POSITION_B": [
        "People routinely and rationally trade personal data for healthcare diagnostics, fraud protection, public safety, and tailored services.",
        "Treating privacy as an absolute trump card can obstruct transparent public-health tracking, tax fairness, and crime prevention.",
        "What matters most is strict accountability over how data is used, not preventing collection altogether."
      ]
    }'::jsonb,
    '{
      "POSITION_A": [
        "Absolute privacy claims can shield domestic abuse, financial fraud, or public-health hazards behind closed doors.",
        "Most individuals reveal through everyday choices that they value convenience more than strict data minimization."
      ],
      "POSITION_B": [
        "Individuals rarely understand downstream data-broker aggregation, making ''rational trade'' claims largely illusory.",
        "Once massive centralized datasets exist, leaks and secondary mission creep historically outrun usage rules."
      ]
    }'::jsonb,
    '[
      "Experimental studies demonstrate that even subtle cues of being watched shift participants toward more conformist choices.",
      "Philosopher Helen Nissenbaum''s ''contextual integrity'' framework defines privacy as appropriate information flow rather than total secrecy."
    ]'::jsonb,
    '[
      "Conditions required for authentic selfhood and democratic citizenship",
      "Balancing collective safety against asymmetric power over personal data"
    ]'::jsonb,
    '{
      "strong_signals": ["defines privacy as contextual boundary/autonomy rather than hiding crime", "engages legitimate collective safety and fraud-prevention uses"],
      "common_misses": ["reducing privacy purely to legal vs illegal conduct", "ignoring how usage-control governance differs from collection limits"]
    }'::jsonb
  ),
  (
    'digital-immortality-mind-uploading',
    'Would a faithful digital upload of a person''s mind still be the same person?',
    'philosophy',
    'hard',
    'Philosophers of personal identity explore whether a hypothetical high-resolution scan that reproduces a brain''s memories, personality, and reasoning inside software would preserve the original person''s life. The puzzle pits psychological continuity theories against biological and embodiment views—and sharpens dramatically if both the biological brain and digital copy coexist.',
    'A faithful digital upload preserving psychological continuity, memories, and agency would genuinely be the same person',
    'A digital upload would be a distinct copy rather than the original person, whose identity is tied to continuous biological embodiment',
    '["psychological continuity", "branching paradox", "biological embodiment", "numerical vs qualitative identity", "substrate independence"]'::jsonb,
    '{
      "POSITION_A": [
        "What makes someone the same person across decades—even as cells replace themselves—is overlapping chains of memory, character, and intention.",
        "If cognition is fundamentally pattern and information processing, gradual neuron-by-neuron replacement preserves continuity across substrates.",
        "The digital mind would authentically experience waking up with first-person memories, commitments, and self-hood."
      ],
      "POSITION_B": [
        "If a non-destructive scan left the original biological person awake beside the upload, both cannot numerically be the exact same individual.",
        "Human consciousness and emotion are deeply entangled with lived hormonal, sensory, and mortal bodily experience, not pure software code.",
        "A copy sharing your memories may be a twin or successor, but your own subjective stream of consciousness would still end at biological death."
      ]
    }'::jsonb,
    '{
      "POSITION_A": [
        "Branching scenarios (creating two simultaneous uploads) break the transitivity of numerical identity.",
        "Simulating a pattern in silicon may replicate outward behavior without guaranteeing genuine subjective experience (qualia)."
      ],
      "POSITION_B": [
        "Derek Parfit argued that what matters for survival is psychological connectedness itself, even if strict numerical identity breaks under branching.",
        "Biological continuity alone fails to capture personhood if a living body permanently loses all memory and consciousness."
      ]
    }'::jsonb,
    '[
      "Derek Parfit''s teletransportation thought experiments are foundational to modern debates on psychological continuity and branching.",
      "Cognitive science increasingly studies ''embodied cognition''—how bodily feedback shapes emotion and reasoning."
    ]'::jsonb,
    '[
      "What constitutes genuine survival and personal identity",
      "Moral and legal rights of conscious digital persons if ever realized"
    ]'::jsonb,
    '{
      "strong_signals": ["engages the non-destructive branching/copying paradox", "distinguishes numerical identity from qualitative similarity"],
      "common_misses": ["assuming identical memories automatically prove numerical identity", "ignoring gradual replacement thought experiments"]
    }'::jsonb
  )
on conflict (slug) do nothing;

commit;
