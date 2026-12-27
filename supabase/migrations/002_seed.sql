-- =============================================================================
-- Project TAFAKKUR — Idempotent Seed Data (9 Achievements + 15 Starter Topics)
-- Migration: 002_seed.sql
-- =============================================================================

begin;

-- -----------------------------------------------------------------------------
-- 1. Rare Achievements (9)
-- -----------------------------------------------------------------------------

insert into public.achievements (
  code,
  name,
  rarity,
  public_description,
  hidden_criteria_json
)
values
  (
    'curious_mind',
    'Curious Mind',
    'common',
    'Complete your first full debate across both sides and the steelman round.',
    '{
      "version": "1.0",
      "scope": "career",
      "conditions": {
        "completed_debates_min": 1,
        "require_all_rounds_completed": true,
        "overall_confidence_min": "medium"
      }
    }'::jsonb
  ),
  (
    'perspective_shifter',
    'Perspective Shifter',
    'rare',
    'Defend both assigned sides of a topic with comparable rigor and depth across multiple debates.',
    '{
      "version": "1.0",
      "scope": "career",
      "conditions": {
        "min_debates_matching": 3,
        "max_cross_side_band_gap": 1,
        "min_round1_readiness": "developed",
        "min_round2_readiness": "developed",
        "min_dimensions": { "clarity": 3, "logic": 3 },
        "overall_confidence_min": "high"
      }
    }'::jsonb
  ),
  (
    'assumption_hunter',
    'Assumption Hunter',
    'rare',
    'Uncover and examine hidden premises rather than only contesting surface claims.',
    '{
      "version": "1.0",
      "scope": "career",
      "conditions": {
        "min_debates_matching": 2,
        "required_checklist_flags": ["surfaced_hidden_premise", "tested_scope_boundary"],
        "min_dimensions": { "logic": 3, "pushback": 3 },
        "overall_confidence_min": "high"
      }
    }'::jsonb
  ),
  (
    'steelmancer',
    'Steelmancer',
    'very_rare',
    'Repeatedly articulate the strongest, most charitable version of the opposing case—beyond merely completing the round.',
    '{
      "version": "1.0",
      "scope": "career",
      "conditions": {
        "min_debates_matching": 3,
        "min_dimensions": { "steelman": 4, "clarity": 3 },
        "required_checklist_flags": ["no_strawman", "addressed_strongest_opposing_mechanism", "preserved_opposing_values"],
        "forbidden_annotations_in_steelman": ["mistake", "blunder"],
        "overall_confidence_min": "high"
      }
    }'::jsonb
  ),
  (
    'equal_standards',
    'Equal Standards',
    'very_rare',
    'Apply the same evidentiary and logical standards to both sides of the argument.',
    '{
      "version": "1.0",
      "scope": "career",
      "conditions": {
        "min_debates_matching": 3,
        "min_dimensions": { "consistency": 4, "evidence": 3 },
        "max_evidential_asymmetry_flags": 0,
        "overall_confidence_min": "high"
      }
    }'::jsonb
  ),
  (
    'devils_advocate',
    'Devil''s Advocate',
    'very_rare',
    'Deliver an exemplary defense of the position you found harder to argue after switching sides.',
    '{
      "version": "1.0",
      "scope": "single_debate",
      "conditions": {
        "min_dimensions": { "logic": 4, "pushback": 3, "evidence": 3 },
        "min_annotations_in_round2": { "best_or_higher": 2 },
        "zero_fallacies_in_round2": true,
        "overall_confidence_min": "high"
      }
    }'::jsonb
  ),
  (
    'intellectual_humility',
    'Intellectual Humility',
    'exceptional',
    'Explicitly revise a claim or acknowledge a genuine trade-off when confronted with stronger counter-evidence.',
    '{
      "version": "1.0",
      "scope": "career",
      "conditions": {
        "min_debates_matching": 3,
        "required_checklist_flags": ["acknowledged_valid_counterpoint", "calibrated_claim_scope", "no_goalpost_shifting"],
        "min_dimensions": { "pushback": 4, "consistency": 3 },
        "overall_confidence_min": "high"
      }
    }'::jsonb
  ),
  (
    'tactician',
    'Tactician',
    'exceptional',
    'Execute a rare, verified non-fallacious tactical move that reframes the debate in good faith.',
    '{
      "version": "1.0",
      "scope": "single_debate",
      "conditions": {
        "required_annotation": {
          "qualification": "tricky",
          "confidence": "high",
          "has_fallacy": false,
          "good_faith": true
        },
        "zero_blunders_in_debate": true,
        "overall_confidence_min": "high"
      }
    }'::jsonb
  ),
  (
    'tafakkur',
    'Tafakkur',
    'legendary',
    'Sustain exemplary, balanced reasoning across multiple domains and weeks of disciplined practice.',
    '{
      "version": "1.0",
      "scope": "career",
      "conditions": {
        "completed_debates_min": 12,
        "distinct_categories_min": 5,
        "min_rhythm_weeks": 4,
        "min_career_averages": {
          "clarity": 3.5,
          "evidence": 3.5,
          "logic": 3.5,
          "pushback": 3.5,
          "steelman": 3.5,
          "consistency": 3.5
        },
        "zero_recent_blunders_last_n_debates": 5
      }
    }'::jsonb
  )
on conflict (code) do nothing;

-- -----------------------------------------------------------------------------
-- 2. Starter Topics (15 balanced, non-polarized topics across 6 categories)
-- -----------------------------------------------------------------------------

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
  -- TECHNOLOGY (3)
  -- =========================================================================
  (
    'ai-generated-art-copyright',
    'Should AI-generated art qualify for copyright?',
    'technology',
    'medium',
    'Copyright law historically grants temporary exclusive rights to encourage creative work by protecting human authorship. Generative image and audio models allow users to produce expressive works through iterative prompting, curation, and editing, raising questions about what degree of human creative control warrants legal ownership versus keeping machine-generated outputs in the public domain.',
    'AI-generated art with meaningful human direction should qualify for copyright protection',
    'AI-generated art should remain ineligible for copyright and belong to the public domain',
    '["human authorship", "creative control", "public domain", "economic incentives", "derivative works"]'::jsonb,
    '{
      "POSITION_A": [
        "Iterative prompting, parameter tuning, and curation represent meaningful human creative direction analogous to photography.",
        "Copyright protection incentivizes studios and independent artists to invest time in new AI-assisted workflows.",
        "Without protection, commercial creators cannot recoup costs or prevent exact replication of complex curated outputs."
      ],
      "POSITION_B": [
        "Copyright is intended to reward human expressive labor, and probabilistic generation severs direct authorship over final details.",
        "Granting monopolies over cheap, high-volume synthetic outputs risks flooding registries and crowding out human artists.",
        "Models trained on existing cultural works make exclusive private ownership of their outputs difficult to justify."
      ]
    }'::jsonb,
    '{
      "POSITION_A": [
        "Unlike a camera capturing a scene, prompt-based tools delegate thousands of aesthetic choices to model weights rather than the operator.",
        "Partial protection for human post-editing already exists without extending copyright to raw generations."
      ],
      "POSITION_B": [
        "Denying all protection may simply push creators to conceal AI use rather than fostering transparent disclosure.",
        "Courts can apply a threshold test of human creative selection rather than a blanket ban."
      ]
    }'::jsonb,
    '[
      "Major copyright offices currently distinguish between purely autonomous machine outputs and human-arranged compilations.",
      "Photography was initially contested as mechanical before courts recognized framing, lighting, and timing as human authorship."
    ]'::jsonb,
    '[
      "Fair compensation and recognition for human creators",
      "Access to a vibrant public domain versus private commercial incentives",
      "Transparency in creative attribution"
    ]'::jsonb,
    '{
      "strong_signals": ["distinguishes raw generation from iterative human curation", "addresses threshold tests and enforcement trade-offs"],
      "common_misses": ["ignoring the difference between model training legality and output ownership", "treating all AI art as either zero-effort or fully human-made"]
    }'::jsonb
  ),
  (
    'ai-labs-misinformation-liability',
    'Should AI labs be liable for misinformation generated by their models?',
    'technology',
    'hard',
    'Large language models can generate persuasive but false claims due to probabilistic text prediction, training data errors, or deliberate user prompting. Policymakers debate whether legal liability should rest with model developers—similar to product-safety regimes—or with the downstream deployers and users who publish false claims, balancing public trust against open innovation.',
    'AI labs should carry legal liability when their models generate harmful misinformation',
    'Liability for misinformation should rest with deployers and users rather than AI model developers',
    '["product liability", "general-purpose technology", "foreseeable misuse", "safe harbors", "open-weight models"]'::jsonb,
    '{
      "POSITION_A": [
        "Developers control model architecture, safety tuning, and release decisions, making them best positioned to prevent systematic failure modes.",
        "Clear liability creates enforceable financial incentives for rigorous hallucination reduction and provenance watermarking.",
        "Waiting for downstream harm after mass deployment shifts externalized social costs onto the public."
      ],
      "POSITION_B": [
        "General-purpose tools like word processors or search engines are not held liable for every falsehood users create with them.",
        "Strict developer liability could chill open-source research and concentrate AI development among a few large incumbents.",
        "Misinformation depends heavily on publication context and intent, which downstream actors—not base model labs—control."
      ]
    }'::jsonb,
    '{
      "POSITION_A": [
        "No current technical method can guarantee zero hallucinations, so strict liability may punish unavoidable statistical errors.",
        "Over-broad liability could incentivize extreme censorship that degrades legitimate educational and journalistic uses."
      ],
      "POSITION_B": [
        "Unlike passive tools, AI models actively synthesize authoritative-sounding fabrications even when users ask neutral factual questions.",
        "Negligence-based or tiered liability can target reckless design without banning general-purpose or open research."
      ]
    }'::jsonb,
    '[
      "Product liability law often distinguishes between strict liability, negligence, and statutory safe harbors.",
      "AI systems can produce false statements both unintentionally (hallucinations) and via adversarial prompting."
    ]'::jsonb,
    '[
      "Allocation of responsibility across complex technology supply chains",
      "Protection of epistemic trust versus freedom of research and expression",
      "Market concentration and access to open tools"
    ]'::jsonb,
    '{
      "strong_signals": ["differentiates strict liability from negligence or duty-of-care standards", "distinguishes unintentional hallucination from malicious user misuse"],
      "common_misses": ["conflating base-model labs with consumer platforms", "ignoring impact on open-weight ecosystems"]
    }'::jsonb
  ),
  (
    'legal-right-to-sell-personal-data',
    'Should people be legally allowed to sell personal data?',
    'technology',
    'medium',
    'Personal data—ranging from browsing history to biometric and health records—drives much of the digital economy, yet individuals rarely receive direct payment for it. Proposals for personal data markets argue that people should own and monetize their information directly, while privacy advocates treat data protection as a fundamental right that cannot safely be traded away.',
    'Individuals should have the legal right to sell their own personal data directly',
    'Personal data should be treated as a non-tradable right rather than a commodity people can sell',
    '["data sovereignty", "inalienable rights", "informed consent", "network externalities", "economic coercion"]'::jsonb,
    '{
      "POSITION_A": [
        "Companies already profit from user data; allowing individuals to sell it captures value for the people who generate it.",
        "Explicit pricing makes data collection transparent instead of hiding it behind opaque free-service agreements.",
        "Personal autonomy includes deciding how to use and monetize one''s own information."
      ],
      "POSITION_B": [
        "Data markets risk turning privacy into a luxury good that low-income people feel pressured to forfeit for cash.",
        "Individual data often reveals information about relatives, friends, and communities who never consented to the sale.",
        "Downstream data aggregation and resale make truly informed consent nearly impossible once data leaves a person''s control."
      ]
    }'::jsonb,
    '{
      "POSITION_A": [
        "Individual records have very small marginal market value, meaning direct payouts might be trivial while privacy losses are permanent.",
        "Once sold, data can be copied indefinitely and combined with future datasets in unforeseen ways."
      ],
      "POSITION_B": [
        "Banning sales does not stop implicit data-for-services trades unless free ad-supported platforms are also restricted.",
        "Regulated data fiduciaries or licensing models could allow revocable compensation without permanent surrender."
      ]
    }'::jsonb,
    '[
      "Genetic, contact-list, and location datasets routinely carry inferential information about non-consenting third parties.",
      "Data brokers currently buy and sell aggregated consumer profiles in many jurisdictions without direct payouts to individuals."
    ]'::jsonb,
    '[
      "Individual autonomy versus paternalistic protection",
      "Distributional fairness and economic vulnerability",
      "Collective privacy externalities"
    ]'::jsonb,
    '{
      "strong_signals": ["addresses third-party privacy externalities", "distinguishes revocable licensing from permanent sale"],
      "common_misses": ["assuming individual data has high standalone price", "ignoring existing implicit data-for-access barter"]
    }'::jsonb
  ),

  -- =========================================================================
  -- EDUCATION (3)
  -- =========================================================================
  (
    'universities-portfolios-vs-exams',
    'Should universities replace graded exams with portfolio assessments?',
    'education',
    'easy',
    'Higher education has long relied on timed, proctored exams to measure individual mastery at scale. Portfolio assessments—collections of projects, revisions, and applied work assembled over a term—aim to reflect authentic workplace skills, though they introduce new challenges around grading consistency, faculty workload, and authorship verification.',
    'Universities should replace traditional graded exams with portfolio assessments',
    'Universities should retain graded exams rather than replacing them with portfolios',
    '["authentic assessment", "inter-rater reliability", "authorship verification", "test anxiety", "recall fluency"]'::jsonb,
    '{
      "POSITION_A": [
        "Portfolios measure applied synthesis, revision, and problem-solving that mirror real professional work better than timed memorization.",
        "Ongoing portfolio work reduces high-stakes exam anxiety and rewards sustained learning over last-minute cramming.",
        "Students can demonstrate growth over time across diverse formats suited to their discipline."
      ],
      "POSITION_B": [
        "Proctored exams verify unassisted individual mastery, which is increasingly critical when AI tools and outside help can produce polished portfolios.",
        "Standardized exams scale fairly across large cohorts with higher grading consistency and lower subjective bias.",
        "Rapid recall and reasoning under time pressure are genuinely valuable competencies in fields like medicine, engineering, and law."
      ]
    }'::jsonb,
    '{
      "POSITION_A": [
        "Subjective rubrics and heavy faculty grading loads can make portfolios less equitable and harder to standardize across large classes.",
        "Without oral defenses or controlled checkpoints, verifying who actually created portfolio artifacts is difficult."
      ],
      "POSITION_B": [
        "Timed exams often measure test-taking speed and short-term memorization rather than durable conceptual understanding.",
        "Oral checks or staged drafts can verify authorship in portfolios without reverting exclusively to written exams."
      ]
    }'::jsonb,
    '[
      "Higher-education assessment research shows trade-offs between validity (measuring authentic skills) and reliability (consistent scoring across graders).",
      "Generative AI has lowered the cost of producing unproctored essays and code submissions."
    ]'::jsonb,
    '[
      "Fairness and equal evaluation across diverse learners",
      "Credential integrity for employers and the public",
      "Faculty capacity and resource equity"
    ]'::jsonb,
    '{
      "strong_signals": ["weighs validity against reliability and authorship verification", "considers disciplinary differences"],
      "common_misses": ["ignoring grading scalability", "assuming exams only test rote memorization"]
    }'::jsonb
  ),
  (
    'schools-ban-smartphones',
    'Should schools ban smartphones during the school day?',
    'education',
    'easy',
    'Many school districts are adopting bell-to-bell smartphone restrictions using lockers or sealed pouches in response to classroom distraction and social conflict. Critics of blanket bans argue that schools should teach responsible digital self-regulation and preserve direct parent-student communication during emergencies or after-school logistics.',
    'Schools should enforce a full bell-to-bell ban on student smartphones',
    'Schools should manage smartphone use through policies and digital literacy rather than a full-day ban',
    '["attention fragmentation", "self-regulation", "enforcement burden", "emergency communication", "social climate"]'::jsonb,
    '{
      "POSITION_A": [
        "Removing phones from classrooms and hallways eliminates constant notification switching and improves sustained focus.",
        "Bell-to-bell bans create a shared norm that reduces peer cyberbullying, secret filming, and social comparison during school hours.",
        "Clear, uniform rules relieve teachers from having to police individual device use minute by minute."
      ],
      "POSITION_B": [
        "Blanket bans postpone rather than teach the self-regulation habits students need in college and workplaces.",
        "Parents and students value immediate contact for family logistics, medical monitoring, and emergency reassurance.",
        "Enforcement can consume administrative time and escalate disciplinary friction over minor infractions."
      ]
    }'::jsonb,
    '{
      "POSITION_A": [
        "Strict bans without medical or accessibility carve-outs can disadvantage students who rely on apps for health or translation.",
        "Students may still circumvent poorly resourced bans, creating unequal enforcement."
      ],
      "POSITION_B": [
        "Asking adolescents to resist algorithms engineered for maximum attention during class places an unrealistic burden on developing self-control.",
        "Emergency experts often note that mass student phone use during crises can jam networks and distract from safety instructions."
      ]
    }'::jsonb,
    '[
      "Cognitive studies indicate that even the visible presence of a smartphone can reduce available working memory during complex tasks.",
      "Most bell-to-bell school policies include exemptions for documented medical or disability accommodations."
    ]'::jsonb,
    '[
      "Student autonomy versus protective environments",
      "Collective classroom focus versus individual family preferences",
      "Equitable enforcement of school rules"
    ]'::jsonb,
    '{
      "strong_signals": ["addresses collective action problem of attention", "considers practical enforcement and medical exemptions"],
      "common_misses": ["ignoring teacher enforcement burden", "treating emergency safety as a one-sided point"]
    }'::jsonb
  ),
  (
    'university-worth-its-cost',
    'Is university still worth its cost for most students?',
    'education',
    'medium',
    'University tuition and living expenses have risen substantially in many countries, leading students to take on significant debt or foregone earnings. At the same time, degree holders continue to show higher average lifetime earnings and broader career mobility, though outcomes vary widely by field of study, institution, and completion rate.',
    'University remains worth its cost for most students',
    'University is no longer worth its cost for most students',
    '["wage premium", "opportunity cost", "completion risk", "credential inflation", "non-monetary returns"]'::jsonb,
    '{
      "POSITION_A": [
        "Across most economies, bachelor''s degree holders earn substantially more over a lifetime and face lower unemployment rates than non-graduates.",
        "University provides durable analytical skills, professional networks, and adaptability across changing labor markets.",
        "Non-financial benefits—such as civic engagement, exposure to diverse ideas, and personal development—add long-term value."
      ],
      "POSITION_B": [
        "Averages hide wide dispersion: students who attend high-cost programs, enter lower-paying fields, or leave without finishing often face negative financial returns.",
        "Four years of tuition plus foregone wages create steep opportunity costs compared with skilled trades, apprenticeships, or targeted certifications.",
        "Credential inflation means many degrees act as expensive screening signals rather than delivering proportionate skill gains."
      ]
    }'::jsonb,
    '{
      "POSITION_A": [
        "Historical wage premiums may shrink if tuition rises faster than entry-level salaries or if employers drop degree requirements.",
        "Completion risk is asymmetric: borrowers who do not graduate carry debt without the degree premium."
      ],
      "POSITION_B": [
        "Public, in-state, or subsidized universities often cost far less than headline private tuition figures.",
        "Alternative pathways like trades or bootcamps can carry physical strain, narrower geographic mobility, or faster skill obsolescence."
      ]
    }'::jsonb,
    '[
      "Labor statistics consistently show an average earnings premium for degree holders, alongside high variance by major and completion status.",
      "Net price after grants and public subsidies differs sharply across countries and institution types."
    ]'::jsonb,
    '[
      "Intergenerational mobility and equal opportunity",
      "Financial risk borne by young adults",
      "Civic versus purely economic purposes of higher education"
    ]'::jsonb,
    '{
      "strong_signals": ["distinguishes averages from distribution/variance", "accounts for completion risk and opportunity cost"],
      "common_misses": ["using only headline private tuition or only median graduate earnings", "ignoring non-US/subsidized systems or alternative pathways"]
    }'::jsonb
  ),

  -- =========================================================================
  -- ETHICS (3)
  -- =========================================================================
  (
    'honesty-always-best-policy',
    'Is honesty always the best policy?',
    'ethics',
    'easy',
    'Honesty underpins interpersonal trust, reliable institutions, and informed autonomy. Yet everyday and extreme dilemmas—from compassionate tact to protecting innocent people from harm—raise a classic ethical tension between upholding a universal rule of truthfulness and permitting exceptions when deception prevents greater suffering.',
    'Honesty is always the best policy, even when the truth is uncomfortable or costly',
    'Honesty is not always the best policy; some situations morally justify withholding truth or deceiving',
    '["deontology", "consequentialism", "trust erosion", "paternalism", "harm prevention"]'::jsonb,
    '{
      "POSITION_A": [
        "Truthfulness respects others'' autonomy by letting them make decisions based on reality rather than manipulated beliefs.",
        "Treating honesty as optional invites self-serving rationalizations and erodes the baseline trust relationships depend on.",
        "Even painful truths can be delivered with compassion and timing rather than replaced with deception."
      ],
      "POSITION_B": [
        "Preventing severe, irreversible harm—such as protecting an innocent person from an aggressor—outweighs an absolute duty to tell the truth.",
        "Minor social tact and selective omission preserve dignity and harmony when brutal candor offers no constructive benefit.",
        "Rigid adherence to truth regardless of consequences treats an abstract rule as more important than human well-being."
      ]
    }'::jsonb,
    '{
      "POSITION_A": [
        "Absolute bans on lying struggle with extreme cases where truthfulness directly enables violence or grave injustice.",
        "Distinguishing tactful silence from lying still leaves cases where an explicit falsehood may be the only protective option."
      ],
      "POSITION_B": [
        "People systematically overestimate their ability to judge when a lie is truly benevolent, leading to paternalistic control.",
        "When discovered, even well-intentioned lies often inflict deeper relational damage than the original truth would have."
      ]
    }'::jsonb,
    '[
      "Moral philosophers distinguish between universal duty-based ethics (e.g., Kantian prohibitions on lying) and outcome-based frameworks that weigh competing harms.",
      "Empirical psychology notes that people often rationalize self-protective lies as prosocial."
    ]'::jsonb,
    '[
      "Respect for autonomy versus protection from harm",
      "Rule integrity versus situational judgment",
      "Trust as a fragile collective resource"
    ]'::jsonb,
    '{
      "strong_signals": ["distinguishes extreme harm-prevention cases from everyday convenience lies", "separates compassionate tact from active deception"],
      "common_misses": ["relying solely on a single extreme thought experiment without addressing everyday trust", "equating honesty with cruelty"]
    }'::jsonb
  ),
  (
    'parents-monitor-teenagers-phones',
    'Should parents monitor teenagers'' phones?',
    'ethics',
    'easy',
    'Smartphones give teenagers broad access to information and peer communities while exposing them to online predation, cyberbullying, and addictive design. Parents face a difficult balance between exercising their duty of care through monitoring tools and respecting a teenager''s developing need for privacy, trust, and independent judgment.',
    'Parents should actively monitor their teenagers'' phones to protect their safety and well-being',
    'Parents should not monitor teenagers'' phones and should rely on trust, boundaries, and open communication instead',
    '["duty of care", "developmental privacy", "surveillance vs trust", "age-graduated autonomy", "harm mitigation"]'::jsonb,
    '{
      "POSITION_A": [
        "Parents have a legal and moral responsibility to protect minors from online grooming, scams, and severe cyberbullying.",
        "Adolescent risk assessment is still maturing, so oversight provides a safety net before irreversible mistakes occur.",
        "Transparent monitoring—disclosed openly rather than secretly—can anchor ongoing conversations about digital habits."
      ],
      "POSITION_B": [
        "Reading private messages undermines mutual trust and teaches teenagers to hide behavior or use covert devices.",
        "Privacy is essential for healthy identity formation, peer confidences, and learning independent decision-making.",
        "Monitoring also exposes the private messages of a teenager''s friends who never consented to parental surveillance."
      ]
    }'::jsonb,
    '{
      "POSITION_A": [
        "Intrusive surveillance can deter teens from coming to parents when they actually encounter trouble online.",
        "Blanket monitoring treats a 13-year-old and a 17-year-old identically despite rapid developmental growth."
      ],
      "POSITION_B": [
        "Open communication alone may not catch covert grooming or escalating self-harm content that teens feel ashamed to share.",
        "Light-touch guardrails (screen-time limits, app approvals) can reduce risk without reading private conversations."
      ]
    }'::jsonb,
    '[
      "Child-development literature differentiates transparent parental mediation from covert surveillance.",
      "Monitoring tools range from coarse controls (time limits, app permissions) to full message and location inspection."
    ]'::jsonb,
    '[
      "Parental duty of care versus adolescent privacy rights",
      "Third-party privacy of peers",
      "Building internal judgment versus external compliance"
    ]'::jsonb,
    '{
      "strong_signals": ["distinguishes transparent vs covert monitoring", "differentiates age stages and intensity of oversight"],
      "common_misses": ["treating all monitoring as identical to reading every message", "ignoring third-party peer privacy"]
    }'::jsonb
  ),
  (
    'social-media-restrict-under-16',
    'Should social media platforms restrict users under 16?',
    'ethics',
    'medium',
    'Several jurisdictions have proposed or enacted minimum age restrictions—often set at 16—for social media accounts, citing concerns over sleep loss, compulsive use, and adolescent mental health. Opponents question whether age bans are enforceable without invasive identity checks and warn they could cut off supportive communities for marginalized youth.',
    'Social media platforms should restrict account access for users under 16',
    'Social media platforms should not ban users under 16 and should instead offer safer age-appropriate design',
    '["age verification", "precautionary principle", "youth speech and access", "privacy trade-offs", "platform design"]'::jsonb,
    '{
      "POSITION_A": [
        "Delaying social media entry until 16 protects early adolescents during a peak period of social vulnerability and sleep sensitivity.",
        "Platform-level age gates solve the collective-action problem where individual families struggle to opt out alone.",
        "Society routinely uses age thresholds for products and environments that carry developmental risks."
      ],
      "POSITION_B": [
        "Effective age verification typically requires government IDs or biometric scans, creating major privacy risks for all users.",
        "Bans can isolate rural, disabled, or marginalized teens who rely on online communities for mentorship and support.",
        "Determined teens can bypass restrictions via VPNs or unregulated platforms, moving into less moderated spaces."
      ]
    }'::jsonb,
    '{
      "POSITION_A": [
        "A hard cutoff at 16 creates a cliff-edge where teens enter full-intensity platforms with zero prior guided experience.",
        "Defining which services count as social media (messaging, gaming, video) produces arbitrary enforcement boundaries."
      ],
      "POSITION_B": [
        "Voluntary age-appropriate settings have historically underperformed because engagement-driven business models conflict with youth safety.",
        "Device-level or privacy-preserving age-token schemes could reduce centralized ID collection."
      ]
    }'::jsonb,
    '[
      "Research on adolescent social media use shows mixed, context-dependent effects—harmful for some patterns of use and supportive for others.",
      "Enforcing age thresholds involves trade-offs among accuracy, circumvention, and user privacy."
    ]'::jsonb,
    '[
      "Child protection versus universal digital privacy",
      "Access to community and information for minors",
      "Collective norms versus parental discretion"
    ]'::jsonb,
    '{
      "strong_signals": ["engages with age-verification privacy trade-offs", "distinguishes harmful algorithmic feeds from supportive peer communities"],
      "common_misses": ["assuming age bans are effortlessly enforceable", "treating all online youth experiences as uniformly harmful or uniformly beneficial"]
    }'::jsonb
  ),

  -- =========================================================================
  -- WORK (2)
  -- =========================================================================
  (
    'remote-work-early-career-growth',
    'Does remote work help or hurt early-career growth?',
    'work',
    'easy',
    'Remote and hybrid work expanded rapidly across knowledge industries, giving junior employees geographic flexibility and reduced commuting costs. At the same time, managers and researchers debate whether reduced in-person proximity slows informal mentorship, tacit skill absorption, and internal visibility during formative career years.',
    'Remote work hurts early-career growth compared with in-person work',
    'Remote work helps early-career growth by expanding opportunity and autonomy',
    '["tacit knowledge", "informal mentorship", "geographic mobility", "proximity bias", "written communication"]'::jsonb,
    '{
      "POSITION_A": [
        "In-person offices provide spontaneous feedback, overhearing expert problem-solving, and low-friction mentoring that scheduled video calls rarely replicate.",
        "Junior workers risk proximity bias when promotions and stretch assignments flow more readily to visible in-office peers.",
        "Early-career professionals benefit from structured social onboarding and clearer boundaries between work and personal space."
      ],
      "POSITION_B": [
        "Remote work opens top-tier roles to early-career talent outside expensive metropolitan hubs, dramatically broadening opportunity.",
        "Distributed teams emphasize clear documentation, asynchronous writing, and measurable output over office politics and presenteeism.",
        "Saved commute time and lower living costs allow junior workers to invest more energy in skill-building and avoid early burnout."
      ]
    }'::jsonb,
    '{
      "POSITION_A": [
        "In-person presence does not guarantee good mentorship; poorly managed offices can still leave junior hires isolated.",
        "Requiring relocation to expensive cities excludes talented early-career workers who cannot afford urban housing."
      ],
      "POSITION_B": [
        "Without deliberate management investment in structured remote onboarding, junior employees can stall silently.",
        "Weak professional networks early in a career can reduce long-term referrals and cross-team sponsorship."
      ]
    }'::jsonb,
    '[
      "Empirical studies of software and knowledge workers have found faster initial feedback in co-located teams alongside higher retention and broader hiring pools in remote roles.",
      "Outcomes depend heavily on whether organizations design intentional remote onboarding versus ad-hoc practices."
    ]'::jsonb,
    '[
      "Geographic and socioeconomic equity in career access",
      "Employer responsibility for training junior staff",
      "Fairness in performance evaluation"
    ]'::jsonb,
    '{
      "strong_signals": ["separates structural remote effects from management quality", "weighs geographic access against informal mentorship"],
      "common_misses": ["treating all industries as identical", "assuming hybrid and fully remote carry identical trade-offs"]
    }'::jsonb
  ),
  (
    'four-day-workweek',
    'Should companies adopt a four-day workweek?',
    'work',
    'medium',
    'Four-day workweek trials typically follow the 100-80-100 model: 100% of pay for 80% of hours while maintaining 100% of output through tighter prioritization and fewer meetings. Supporters point to burnout reduction and sustained productivity in pilot studies, while skeptics question whether the model scales beyond salaried knowledge work to continuous-coverage or tight-margin sectors.',
    'Companies should adopt a four-day workweek with no reduction in pay',
    'Companies should maintain a five-day standard rather than adopting a four-day workweek',
    '["100-80-100 model", "marginal productivity", "shift coverage", "work intensification", "labor competitiveness"]'::jsonb,
    '{
      "POSITION_A": [
        "Eliminating low-value meetings and fatigue allows many teams to sustain output in four focused days while improving retention and health.",
        "Pilot programs across multiple countries reported lower turnover, fewer sick days, and stronger recruiting appeal.",
        "Shorter workweeks give workers time for caregiving, civic life, and rest without cutting household income."
      ],
      "POSITION_B": [
        "Hourly, healthcare, retail, manufacturing, and client-service businesses require continuous coverage, meaning a four-day week raises staffing costs.",
        "Compressing five days of work into four can intensify daily stress and crowd out long-term reflection or collaboration.",
        "Early pilot results suffer from selection bias, as participating firms are already motivated and often in flexible knowledge sectors."
      ]
    }'::jsonb,
    '{
      "POSITION_A": [
        "If competitors stay open five days, four-day firms without staggered shifts may lose responsiveness and clients.",
        "Productivity gains from cutting bloat may plateau over time as workloads expand."
      ],
      "POSITION_B": [
        "Staggered schedules can maintain five- or seven-day customer coverage while still giving individual staff four-day weeks.",
        "History shows earlier reductions—such as adopting the five-day, 40-hour week—initially faced similar feasibility objections."
      ]
    }'::jsonb,
    '[
      "Large multi-company trials in the UK and Iceland reported high continuation rates among participating organizations, primarily in office and service firms.",
      "Labor-intensive sectors where output scales closely with presence hours face different unit-cost dynamics than salaried knowledge work."
    ]'::jsonb,
    '[
      "Worker well-being and time autonomy",
      "Equity between salaried knowledge workers and frontline shift workers",
      "Economic sustainability for small and low-margin businesses"
    ]'::jsonb,
    '{
      "strong_signals": ["distinguishes salaried knowledge work from shift-coverage sectors", "addresses pilot selection bias and staggered scheduling"],
      "common_misses": ["confusing four 10-hour days with reduced total hours", "generalizing tech-firm pilots to all industries"]
    }'::jsonb
  ),

  -- =========================================================================
  -- SOCIETY (2)
  -- =========================================================================
  (
    'cities-restrict-private-cars-downtown',
    'Should cities restrict private cars in downtown cores?',
    'society',
    'medium',
    'Many cities are experimenting with pedestrian zones, congestion pricing, and low-traffic downtown cores to curb emissions, noise, and traffic fatalities while reclaiming street space. Debates center on how these restrictions affect local retail, suburban commuters, tradespeople, and residents with mobility disabilities—especially when public transit alternatives are uneven.',
    'Cities should restrict private cars in downtown cores',
    'Cities should preserve private car access in downtown cores rather than restricting it',
    '["induced demand", "last-mile accessibility", "congestion externalities", "transit readiness", "urban retail vitality"]'::jsonb,
    '{
      "POSITION_A": [
        "Private cars consume disproportionate urban space while generating air pollution, noise, and pedestrian fatalities.",
        "Pedestrianized and transit-prioritized cores often increase foot traffic, outdoor commerce, and overall livability.",
        "Restricting private vehicles frees street capacity for reliable buses, emergency services, deliveries, and accessible paratransit."
      ],
      "POSITION_B": [
        "In cities without dense, reliable public transit, car restrictions disproportionately burden outer-ring commuters, families, and small contractors.",
        "People with mobility limitations or caregiving responsibilities often rely on door-to-door private vehicles that transit cannot easily replace.",
        "Businesses dependent on regional car-driving customers risk losing revenue to suburban malls with easy parking."
      ]
    }'::jsonb,
    '{
      "POSITION_A": [
        "Restricting cars before expanding transit capacity can worsen suburban-urban inequities rather than solving congestion.",
        "Traffic displacement onto surrounding residential streets requires careful network redesign."
      ],
      "POSITION_B": [
        "Well-designed car-restricted zones typically exempt disability permit holders, emergency vehicles, and scheduled commercial deliveries.",
        "Status-quo car dominance already excludes residents who cannot afford or safely operate a private vehicle."
      ]
    }'::jsonb,
    '[
      "Urban transport evaluations show that retail and congestion outcomes depend heavily on transit quality, exemptions, and transition planning.",
      "Several European and Asian cities combine downtown vehicle restrictions with congestion fees that fund public transit."
    ]'::jsonb,
    '[
      "Environmental health and street safety",
      "Accessibility for elderly, disabled, and outer-ring residents",
      "Fair allocation of scarce public space"
    ]'::jsonb,
    '{
      "strong_signals": ["accounts for transit readiness and disability/delivery exemptions", "compares car-centric vs transit-centric urban layouts"],
      "common_misses": ["assuming all cities have dense subway networks", "ignoring exemptions for accessibility and logistics"]
    }'::jsonb
  ),
  (
    'social-media-legal-liability-teen-harm',
    'Should social media platforms be legally responsible for harm caused to teenagers?',
    'society',
    'hard',
    'Lawsuits and legislation increasingly target social media companies not just for third-party user posts, but for product-design features such as infinite scroll, autoplay, and engagement-maximizing recommendation algorithms. The debate weighs holding platforms legally accountable for foreseeable design harms against preserving intermediary protections, free expression, and clear causal standards in tort law.',
    'Social media platforms should be legally responsible for foreseeable harms to teenagers caused by their design',
    'Social media platforms should not bear broad legal liability for harms experienced by teenagers online',
    '["intermediary immunity", "design defect vs content", "causation standards", "chilling effects", "duty of care"]'::jsonb,
    '{
      "POSITION_A": [
        "Platforms actively design algorithmic amplification and compulsive hooks; product liability for design defects is distinct from policing user speech.",
        "Internal research and public evidence show financial incentives favor engagement over adolescent safety unless legal accountability corrects them.",
        "Clear statutory duties of care force safety-by-design without requiring case-by-case government censorship of individual posts."
      ],
      "POSITION_B": [
        "Mental health harms are multifactorial—shaped by family, school, genetics, and offline stress—making legal causation difficult to isolate fairly.",
        "Broad liability risks incentivizing aggressive over-moderation and surveillance that chill lawful youth expression and information access.",
        "Litigation-driven rules create unpredictable standards across jurisdictions compared with targeted, transparent regulatory benchmarks."
      ]
    }'::jsonb,
    '{
      "POSITION_A": [
        "Separating product design from content moderation is legally blurry because recommendation algorithms necessarily sort expressive content.",
        "Heavy compliance and litigation costs could entrench giant incumbents while squeezing out smaller, safer community platforms."
      ],
      "POSITION_B": [
        "Tort law routinely handles multi-factor causation through comparative fault and foreseeability standards in other industries.",
        "Without enforceable liability, voluntary industry safety pledges have repeatedly failed to change core engagement mechanics."
      ]
    }'::jsonb,
    '[
      "Recent legal frameworks distinguish between liability for hosting third-party speech and liability for platform design choices.",
      "Epidemiological studies debate the strength and direction of causal links between social media usage and adolescent distress."
    ]'::jsonb,
    '[
      "Corporate accountability versus free expression",
      "Proportionate legal standards under multi-factor causation",
      "Protection of minors without entrenching monopolies"
    ]'::jsonb,
    '{
      "strong_signals": ["distinguishes content liability from product-design liability", "engages with multi-factor causation and chilling effects"],
      "common_misses": ["conflating all platform regulation with direct censorship", "assuming simple single-cause proof of mental health harm"]
    }'::jsonb
  ),

  -- =========================================================================
  -- PHILOSOPHY (2)
  -- =========================================================================
  (
    'better-respected-or-liked',
    'Is it better to be respected or liked?',
    'philosophy',
    'easy',
    'Human relationships and leadership rely on two distinct forms of social regard: respect, grounded in perceived integrity, competence, and fairness; and likability, grounded in warmth, empathy, and personal affinity. While the two often coexist, moments of conflict or unpopular decisions force a choice about which foundation matters more for a flourishing life and effective influence.',
    'It is better to be respected than liked',
    'It is better to be liked than respected',
    '["competence vs warmth", "moral integrity", "social cohesion", "durable trust", "relational well-being"]'::jsonb,
    '{
      "POSITION_A": [
        "Respect is anchored in integrity, reliability, and clear principles, making it more durable when unpopular but necessary choices arise.",
        "Prioritizing likability encourages people-pleasing, conflict avoidance, and compromising one''s standards for approval.",
        "People will trust and cooperate with someone they respect even when they disagree, whereas affection without respect rarely sustains authority."
      ],
      "POSITION_B": [
        "Warmth and likability foster genuine human connection, belonging, and everyday happiness that cold respect alone cannot provide.",
        "People are far more open to persuasion, collaboration, and forgiveness when they genuinely like the person speaking to them.",
        "Pursuing respect at the expense of likability can harden into aloofness, rigidity, or fear-based compliance."
      ]
    }'::jsonb,
    '{
      "POSITION_A": [
        "Respect divorced from warmth can leave a person isolated and unable to inspire voluntary enthusiasm or emotional trust.",
        "What people call respect is sometimes merely deference to status or power rather than genuine esteem."
      ],
      "POSITION_B": [
        "Likability can be superficial and fragile, vanishing as soon as one enforces a boundary or delivers unwelcome feedback.",
        "Without underlying respect, being liked may reduce someone to being taken for granted rather than taken seriously."
      ]
    }'::jsonb,
    '[
      "Social psychology''s stereotype content model identifies warmth and competence as two primary, partially independent dimensions of social judgment.",
      "Leadership studies suggest that combining respect and warmth predicts stronger long-term outcomes than either extreme alone."
    ]'::jsonb,
    '[
      "Authenticity versus social harmony",
      "Leadership effectiveness versus personal fulfillment",
      "Definitions of esteem, warmth, and integrity"
    ]'::jsonb,
    '{
      "strong_signals": ["defines respect and likability clearly rather than caricaturing either", "examines context differences (leadership vs personal life)"],
      "common_misses": ["equating respect with fear", "equating being liked with shallow flattery"]
    }'::jsonb
  ),
  (
    'intent-vs-consequences',
    'Does intent matter more than consequences?',
    'philosophy',
    'hard',
    'When evaluating moral choices, legal responsibility, or personal actions, people routinely weigh what an agent meant to do against what actually happened. Ethical traditions diverge sharply: intent-centered frameworks emphasize agency, motive, and moral character, whereas consequence-centered frameworks prioritize tangible well-being and real-world harm regardless of good intentions.',
    'Intent matters more than consequences when judging an action',
    'Consequences matter more than intent when judging an action',
    '["moral luck", "deontology vs consequentialism", "mens rea", "foreseeable harm", "accountability"]'::jsonb,
    '{
      "POSITION_A": [
        "Agents only fully control their intentions and diligence, whereas real-world outcomes are heavily shaped by luck and unforeseeable factors.",
        "Moral and legal systems distinguish accidental harm from malice because intent reveals character and guides fair blame.",
        "Judging solely by outcomes rewards reckless choices that happen to turn out well and punishes conscientious choices thwarted by bad luck."
      ],
      "POSITION_B": [
        "Real people live with the actual benefits and harms of actions; good intentions do not undo preventable suffering.",
        "Focusing too heavily on inner motives excuses negligence, ideological blindness, and self-deception when policies or actions fail.",
        "Consequences are observable and testable, whereas inner intent is private, easily rationalized, and hard to verify."
      ]
    }'::jsonb,
    '{
      "POSITION_A": [
        "Purely good intentions paired with willful ignorance or poor foresight still produce serious moral culpability.",
        "In public policy and institutional design, outcomes must dominate because leaders are accountable for systemic effects."
      ],
      "POSITION_B": [
        "Pure consequentialism struggles to explain why an attempted harm that fails by chance still deserves moral condemnation.",
        "Ignoring intent undermines fairness when two people act with identical care but experience different random outcomes."
      ]
    }'::jsonb,
    '[
      "Criminal law typically separates mens rea (mental state/intent) from actus reus and harm severity, while civil negligence focuses on foreseeable outcomes.",
      "Philosophers refer to the tension between control and outcome-based blame as the problem of moral luck."
    ]'::jsonb,
    '[
      "Fairness in praise and blame",
      "Responsibility for foreseeable but unintended harm",
      "Personal moral evaluation versus institutional accountability"
    ]'::jsonb,
    '{
      "strong_signals": ["engages with moral luck and foreseeability/negligence", "distinguishes personal blameworthiness from policy evaluation"],
      "common_misses": ["treating intent as synonymous with ignorance of consequences", "ignoring attempted-but-failed harm cases"]
    }'::jsonb
  )
on conflict (slug) do nothing;

commit;
