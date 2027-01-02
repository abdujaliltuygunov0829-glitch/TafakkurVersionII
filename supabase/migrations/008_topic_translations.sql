-- =============================================================================
-- Project TAFAKKUR — Multilingual Topic Translations & Locale Preferences
-- Migration: 008_topic_translations.sql
-- Target: Supabase PostgreSQL 17 (additive only — never alters 001-007)
-- Adds:
--   1. public.topic_translations (normalized translations for uz-Latn & uz-Cyrl)
--   2. public.user_profiles.locale ('en' | 'uz-Latn' | 'uz-Cyrl')
--   3. public.debates.locale ('en' | 'uz-Latn' | 'uz-Cyrl')
--   4. Idempotent seed of all 45 active topics x 2 Uzbek scripts = 90 rows
-- =============================================================================

begin;

-- -----------------------------------------------------------------------------
-- 1. Normalized Topic Translations Table
-- -----------------------------------------------------------------------------

create table if not exists public.topic_translations (
  topic_id uuid not null references public.topics(id) on delete cascade,
  locale text not null check (locale in ('en', 'uz-Latn', 'uz-Cyrl')),
  title text not null check (length(btrim(title)) > 0),
  neutral_context text not null check (length(btrim(neutral_context)) > 0),
  position_a_label text not null check (length(btrim(position_a_label)) > 0),
  position_b_label text not null check (length(btrim(position_b_label)) > 0),
  key_concepts_json jsonb not null default '[]'::jsonb
    check (jsonb_typeof(key_concepts_json) = 'array'),
  is_reviewed boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (topic_id, locale)
);

create index if not exists topic_translations_locale_idx
  on public.topic_translations (locale);

drop trigger if exists topic_translations_set_updated_at on public.topic_translations;
create trigger topic_translations_set_updated_at
  before update on public.topic_translations
  for each row execute function public.set_updated_at();

alter table public.topic_translations enable row level security;

revoke all on table public.topic_translations
  from public, anon, authenticated;

grant all on table public.topic_translations
  to service_role;

grant select on table public.topic_translations
  to authenticated;

drop policy if exists topic_translations_select_authenticated on public.topic_translations;
create policy topic_translations_select_authenticated
  on public.topic_translations
  for select
  to authenticated
  using (true);

-- -----------------------------------------------------------------------------
-- 2. Additive Locale Columns on user_profiles & debates
-- -----------------------------------------------------------------------------

alter table public.user_profiles
  add column if not exists locale text not null default 'en'
    check (locale in ('en', 'uz-Latn', 'uz-Cyrl'));

alter table public.debates
  add column if not exists locale text not null default 'en'
    check (locale in ('en', 'uz-Latn', 'uz-Cyrl'));

-- -----------------------------------------------------------------------------
-- 3. Seed All 45 Active Topics in uz-Latn (U+02BB/U+02BC) & uz-Cyrl (90 rows)
--    Marked is_reviewed = false for native editorial review.
-- -----------------------------------------------------------------------------

insert into public.topic_translations (
  topic_id,
  locale,
  title,
  neutral_context,
  position_a_label,
  position_b_label,
  key_concepts_json,
  is_reviewed
)
select
  t.id,
  v.locale,
  v.title,
  v.neutral_context,
  v.position_a_label,
  v.position_b_label,
  v.key_concepts_json,
  false
from (
  values
  (
    'ai-generated-art-copyright',
    'uz-Latn',
    'Sunʼiy intellekt yaratgan sanʼat asarlari mualliflik huquqi bilan himoyalanishi kerakmi?',
    'Mualliflik huquqi tarixan inson ijodini ragʻbatlantirish uchun vaqtinchalik mutlaq huquqlar berib kelgan. Generativ tasvir va audio modellar foydalanuvchilarga bosqichma-bosqich soʻrovlar, saralash va tahrir orqali ifodali asarlar yaratish imkonini bermoqda. Bu esa insonning qanday darajadagi ijodiy boshqaruvi huquqiy egalikka asos boʻlishi va mashina yaratgan natijalar qachon umumiy mulkda qolishi kerakligi haqida bahs uygʻotmoqda.',
    'Insonning sezilarli ijodiy boshqaruvi bilan yaratilgan SI sanʼati mualliflik huquqi bilan himoyalanishi kerak',
    'SI yaratgan sanʼat asarlari mualliflik huquqiga ega boʻlmasligi va umumiy mulkda qolishi kerak',
    '["inson muallifligi","ijodiy nazorat","umumiy mulk","iqtisodiy ragʻbat","hosila asarlar"]'::jsonb
  ),
  (
    'ai-generated-art-copyright',
    'uz-Cyrl',
    'Сунъий интеллект яратган санъат асарлари муаллифлик ҳуқуқи билан ҳимояланиши керакми?',
    'Муаллифлик ҳуқуқи тарихан инсон ижодини рағбатлантириш учун вақтинчалик мутлақ ҳуқуқлар бериб келган. Генератив тасвир ва аудио моделлар фойдаланувчиларга босқичма-босқич сўровлар, саралаш ва таҳрир орқали ифодали асарлар яратиш имконини бермоқда. Бу эса инсоннинг қандай даражадаги ижодий бошқаруви ҳуқуқий эгаликка асос бўлиши ва машина яратган натижалар қачон умумий мулкда қолиши кераклиги ҳақида баҳс уйғотмоқда.',
    'Инсоннинг сезиларли ижодий бошқаруви билан яратилган СИ санъати муаллифлик ҳуқуқи билан ҳимояланиши керак',
    'СИ яратган санъат асарлари муаллифлик ҳуқуқига эга бўлмаслиги ва умумий мулкда қолиши керак',
    '["инсон муаллифлиги","ижодий назорат","умумий мулк","иқтисодий рағбат","ҳосила асарлар"]'::jsonb
  ),
  (
    'ai-labs-misinformation-liability',
    'uz-Latn',
    'SI laboratoriyalari oʻz modellari tarqatgan yolgʻon maʼlumotlar uchun javobgar boʻlishi kerakmi?',
    'Katta til modellari ehtimoliy matn tuzish, oʻqitish maʼlumotlaridagi xatolar yoki foydalanuvchi soʻrovlari tufayli ishonarli koʻrinadigan yolgʻon daʼvolar yaratishi mumkin. Mutaxassislar huquqiy javobgarlik model ishlab chiquvchilari zimmasida boʻlishi kerakmi yoki yolgʻon maʼlumotni eʼlon qilgan foydalanuvchi va tizim egalariga yuklanishi lozimmi, degan masala ustida bahslashmoqda.',
    'SI laboratoriyalari oʻz modellari zararli yolgʻon maʼlumot yaratganda huquqiy javobgarlikni zimmasiga olishi kerak',
    'Yolgʻon maʼlumot uchun javobgarlik model ishlab chiquvchilari emas, balki uni qoʻllovchi va tarqatuvchilar zimmasida boʻlishi kerak',
    '["mahsulot javobgarligi","umumiy maqsadli texnologiya","oldindan koʻriladigan zarar","himoya kafolati","ochiq vaznli modellar"]'::jsonb
  ),
  (
    'ai-labs-misinformation-liability',
    'uz-Cyrl',
    'СИ лабораториялари ўз моделлари тарқатган ёлғон маълумотлар учун жавобгар бўлиши керакми?',
    'Катта тил моделлари эҳтимолий матн тузиш, ўқитиш маълумотларидаги хатолар ёки фойдаланувчи сўровлари туфайли ишонарли кўринадиган ёлғон даъволар яратиши мумкин. Мутахассислар ҳуқуқий жавобгарлик модел ишлаб чиқувчилари зиммасида бўлиши керакми ёки ёлғон маълумотни эълон қилган фойдаланувчи ва тизим эгаларига юкланиши лозимми, деган масала устида баҳслашмоқда.',
    'СИ лабораториялари ўз моделлари зарарли ёлғон маълумот яратганда ҳуқуқий жавобгарликни зиммасига олиши керак',
    'Ёлғон маълумот учун жавобгарлик модел ишлаб чиқувчилари эмас, балки уни қўлловчи ва тарқатувчилар зиммасида бўлиши керак',
    '["маҳсулот жавобгарлиги","умумий мақсадли технология","олдиндан кўриладиган зарар","ҳимоя кафолати","очиқ вазнли моделлар"]'::jsonb
  ),
  (
    'legal-right-to-sell-personal-data',
    'uz-Latn',
    'Insonlarga oʻz shaxsiy maʼlumotlarini qonuniy ravishda sotish huquqi berilishi kerakmi?',
    'Qidiruv tarixidan tortib biometrik va tibbiy maʼlumotlargacha boʻlgan shaxsiy axborot raqamli iqtisodiyotning asosini tashkil qiladi, ammo odamlar buning uchun bevosita haq olmaydi. Shaxsiy maʼlumotlar bozori tarafdorlari inson oʻz axborotidan daromad koʻrishi kerak desa, maxfiylik himoyachilari uni sotib boʻlmaydigan asosiy huquq deb hisoblaydi.',
    'Fuqarolarga oʻz shaxsiy maʼlumotlarini toʻgʻridan-toʻgʻri sotish boʻyicha qonuniy huquq berilishi kerak',
    'Shaxsiy maʼlumotlar sotiladigan tovar emas, balki ajralmas huquq sifatida himoya qilinishi kerak',
    '["maʼlumot suvereniteti","ajralmas huquqlar","ongli rozilik","tarmoq taʼsiri","iqtisodiy bosim"]'::jsonb
  ),
  (
    'legal-right-to-sell-personal-data',
    'uz-Cyrl',
    'Инсонларга ўз шахсий маълумотларини қонуний равишда сотиш ҳуқуқи берилиши керакми?',
    'Қидирув тарихидан тортиб биометрик ва тиббий маълумотларгача бўлган шахсий ахборот рақамли иқтисодиётнинг асосини ташкил қилади, аммо одамлар бунинг учун бевосита ҳақ олмайди. Шахсий маълумотлар бозори тарафдорлари инсон ўз ахборотидан даромад кўриши керак деса, махфийлик ҳимоячилари уни сотиб бўлмайдиган асосий ҳуқуқ деб ҳисоблайди.',
    'Фуқароларга ўз шахсий маълумотларини тўғридан-тўғри сотиш бўйича қонуний ҳуқуқ берилиши керак',
    'Шахсий маълумотлар сотиладиган товар эмас, балки ажралмас ҳуқуқ сифатида ҳимоя қилиниши керак',
    '["маълумот суверенитети","ажралмас ҳуқуқлар","онгли розилик","тармоқ таъсири","иқтисодий босим"]'::jsonb
  ),
  (
    'universities-portfolios-vs-exams',
    'uz-Latn',
    'Universitetlar baholanadigan imtihonlar oʻrniga portfolio tizimiga oʻtishi kerakmi?',
    'Oliy taʼlim uzoq yillar davomida bilimlarni vaqt chegaralangan nazoratli imtihonlar orqali baholab kelgan. Semestr davomida toʻplanadigan loyihalar va amaliy ishlar majmuasi — portfolio esa haqiqiy kasbiy koʻnikmalarni aks ettirishni maqsad qiladi, biroq baholash xolisligi, oʻqituvchilar yuklamasi va mustaqil bajarilganlikni tekshirish borasida yangi savollar tugʻdiradi.',
    'Universitetlar anʼanaviy imtihonlar oʻrnini portfolio asosidagi baholashga almashtirishi kerak',
    'Universitetlar portfolio oʻrniga baholanadigan imtihonlarni saqlab qolishi kerak',
    '["amaliy baholash","baholash barqarorligi","mualliflikni tekshirish","imtihon hayajoni","tezkor fikrlash"]'::jsonb
  ),
  (
    'universities-portfolios-vs-exams',
    'uz-Cyrl',
    'Университетлар баҳоланадиган имтиҳонлар ўрнига портфолио тизимига ўтиши керакми?',
    'Олий таълим узоқ йиллар давомида билимларни вақт чегараланган назоратли имтиҳонлар орқали баҳолаб келган. Семестр давомида тўпланадиган лойиҳалар ва амалий ишлар мажмуаси — портфолио эса ҳақиқий касбий кўникмаларни акс эттиришни мақсад қилади, бироқ баҳолаш холислиги, ўқитувчилар юкламаси ва мустақил бажарилганликни текшириш борасида янги саволлар туғдиради.',
    'Университетлар анъанавий имтиҳонлар ўрнини портфолио асосидаги баҳолашга алмаштириши керак',
    'Университетлар портфолио ўрнига баҳоланадиган имтиҳонларни сақлаб қолиши керак',
    '["амалий баҳолаш","баҳолаш барқарорлиги","муаллифликни текшириш","имтиҳон ҳаяжони","тезкор фикрлаш"]'::jsonb
  ),
  (
    'schools-ban-smartphones',
    'uz-Latn',
    'Maktablarda dars kuni davomida smartfonlardan foydalanishni taqiqlash kerakmi?',
    'Koʻplab maktablar darsdagi chalgʻish va oʻquvchilar oʻrtasidagi nizolarni kamaytirish uchun qoʻngʻiroqdan qoʻngʻiroqqacha smartfonlarni cheklamoqda. Umumiy taqiqqa qarshilar esa maktablar raqamli oʻzini boshqarishni oʻrgatishi hamda favqulodda vaziyatlarda ota-ona bilan tezkor aloqani saqlab qolishi kerakligini taʼkidlaydi.',
    'Maktablarda oʻquv kuni davomida smartfonlardan foydalanishni toʻliq taqiqlash lozim',
    'Maktablar toʻliq taqiq oʻrniga aniq qoidalar va raqamli madaniyat orqali smartfonlardan foydalanishni tartibga solishi kerak',
    '["diqqat boʻlinishi","oʻzini boshqarish","nazorat yuklamasi","favqulodda aloqa","maktab muhiti"]'::jsonb
  ),
  (
    'schools-ban-smartphones',
    'uz-Cyrl',
    'Мактабларда дарс куни давомида смартфонлардан фойдаланишни тақиқлаш керакми?',
    'Кўплаб мактаблар дарсдаги чалғиш ва ўқувчилар ўртасидаги низоларни камайтириш учун қўнғироқдан қўнғироққача смартфонларни чекламоқда. Умумий тақиққа қаршилар эса мактаблар рақамли ўзини бошқаришни ўргатиши ҳамда фавқулодда вазиятларда ота-она билан тезкор алоқани сақлаб қолиши кераклигини таъкидлайди.',
    'Мактабларда ўқув куни давомида смартфонлардан фойдаланишни тўлиқ тақиқлаш лозим',
    'Мактаблар тўлиқ тақиқ ўрнига аниқ қоидалар ва рақамли маданият орқали смартфонлардан фойдаланишни тартибга солиши керак',
    '["диққат бўлиниши","ўзини бошқариш","назорат юкламаси","фавқулодда алоқа","мактаб муҳити"]'::jsonb
  ),
  (
    'university-worth-its-cost',
    'uz-Latn',
    'Bugungi kunda universitet taʼlimi koʻpchilik talabalar uchun oʻz xarajatini oqlaydimi?',
    'Koʻplab mamlakatlarda oliy taʼlim kontrakti va yashash xarajatlari sezilarli darajada oshib, talabalarni katta qarz yoki boy berilgan daromad oldida qoldirmoqda. Shu bilan birga, diplom egalari oʻrtacha hisobda yuqoriroq umrboqiy daromad va kengroq kasbiy imkoniyatlarga ega boʻlsa-da, natijalar soha, oliygoh va oʻqishni bitirish darajasiga qarab keskin farq qiladi.',
    'Universitet taʼlimi koʻpchilik talabalar uchun hamon oʻz xarajatini oqlaydi',
    'Universitet taʼlimi koʻpchilik talabalar uchun endi oʻz xarajatini oqlamaydi',
    '["diplom daromadi","muqobil xarajat","bitirmaslik xavfi","diplom qadrsizlanishi","nomoddiy qiymat"]'::jsonb
  ),
  (
    'university-worth-its-cost',
    'uz-Cyrl',
    'Бугунги кунда университет таълими кўпчилик талабалар учун ўз харажатини оқлайдими?',
    'Кўплаб мамлакатларда олий таълим контракти ва яшаш харажатлари сезиларли даражада ошиб, талабаларни катта қарз ёки бой берилган даромад олдида қолдирмоқда. Шу билан бирга, диплом эгалари ўртача ҳисобда юқорироқ умрбоқий даромад ва кенгроқ касбий имкониятларга эга бўлса-да, натижалар соҳа, олийгоҳ ва ўқишни битириш даражасига қараб кескин фарқ қилади.',
    'Университет таълими кўпчилик талабалар учун ҳамон ўз харажатини оқлайди',
    'Университет таълими кўпчилик талабалар учун энди ўз харажатини оқламайди',
    '["диплом даромади","муқобил харажат","битирмаслик хавфи","диплом қадрсизланиши","номоддий қиймат"]'::jsonb
  ),
  (
    'honesty-always-best-policy',
    'uz-Latn',
    'Rostgoʻylik har doim eng toʻgʻri yoʻlmi?',
    'Rostgoʻylik insonlararo ishonch, barqaror jamiyat va ongli qaror qabul qilishning tayanchidir. Biroq kundalik muloyimlikdan tortib begunoh insonni xavfdan asrashgacha boʻlgan vaziyatlar axloqiy ziddiyatni yuzaga chiqaradi: haqiqatni mutlaq qoida sifatida saqlash kerakmi yoki katta zararning oldini olish uchun istisnolarga yoʻl qoʻyish joizmi?',
    'Haqiqat achchiq yoki qimmatga tushsa ham, rostgoʻylik har doim eng toʻgʻri yoʻldir',
    'Rostgoʻylik har doim ham eng toʻgʻri yoʻl emas; ayrim vaziyatlarda haqiqatni yashirish axloqan oqlanadi',
    '["burch axloqi","oqibat axloqi","ishonch yemirilishi","ortiqcha homiylik","zararning oldini olish"]'::jsonb
  ),
  (
    'honesty-always-best-policy',
    'uz-Cyrl',
    'Ростгўйлик ҳар доим энг тўғри йўлми?',
    'Ростгўйлик инсонлараро ишонч, барқарор жамият ва онгли қарор қабул қилишнинг таянчидир. Бироқ кундалик мулойимликдан тортиб бегуноҳ инсонни хавфдан асрашгача бўлган вазиятлар ахлоқий зиддиятни юзага чиқаради: ҳақиқатни мутлақ қоида сифатида сақлаш керакми ёки катта зарарнинг олдини олиш учун истисноларга йўл қўйиш жоизми?',
    'Ҳақиқат аччиқ ёки қимматга тушса ҳам, ростгўйлик ҳар доим энг тўғри йўлдир',
    'Ростгўйлик ҳар доим ҳам энг тўғри йўл эмас; айрим вазиятларда ҳақиқатни яшириш ахлоқан оқланади',
    '["бурч ахлоқи","оқибат ахлоқи","ишонч емирилиши","ортиқча ҳомийлик","зарарнинг олдини олиш"]'::jsonb
  ),
  (
    'parents-monitor-teenagers-phones',
    'uz-Latn',
    'Ota-onalar oʻsmir farzandlarining telefonini nazorat qilishi kerakmi?',
    'Smartfonlar oʻsmirlarga bilim va muloqot uchun keng eshik ochsa-da, ularni onlayn tahdidlar, kiberbulling va qaramlik uygʻotuvchi tizimlar xavfiga ham roʻpara qiladi. Ota-onalar farzand xavfsizligini nazorat vositalari bilan taʼminlash hamda oʻsmirning shaxsiy makon, ishonch va mustaqil fikrlash ehtiyoji oʻrtasida nozik muvozanat topishi kerak.',
    'Ota-onalar farzandlarining xavfsizligi va farovonligi uchun ularning telefonini faol nazorat qilishi kerak',
    'Ota-onalar oʻsmirlarning telefonini tekshirmasligi, buning oʻrniga ishonch, chegaralar va ochiq muloqotga tayanishi kerak',
    '["gʻamxoʻrlik burchi","yoshga xos maxfiylik","nazorat va ishonch","bosqichma-bosqich mustaqillik","xavfni kamaytirish"]'::jsonb
  ),
  (
    'parents-monitor-teenagers-phones',
    'uz-Cyrl',
    'Ота-оналар ўсмир фарзандларининг телефонини назорат қилиши керакми?',
    'Смартфонлар ўсмирларга билим ва мулоқот учун кенг эшик очса-да, уларни онлайн таҳдидлар, кибербуллинг ва қарамлик уйғотувчи тизимлар хавфига ҳам рўпара қилади. Ота-оналар фарзанд хавфсизлигини назорат воситалари билан таъминлаш ҳамда ўсмирнинг шахсий макон, ишонч ва мустақил фикрлаш эҳтиёжи ўртасида нозик мувозанат топиши керак.',
    'Ота-оналар фарзандларининг хавфсизлиги ва фаровонлиги учун уларнинг телефонини фаол назорат қилиши керак',
    'Ота-оналар ўсмирларнинг телефонини текширмаслиги, бунинг ўрнига ишонч, чегаралар ва очиқ мулоқотга таяниши керак',
    '["ғамхўрлик бурчи","ёшга хос махфийлик","назорат ва ишонч","босқичма-босқич мустақиллик","хавфни камайтириш"]'::jsonb
  ),
  (
    'social-media-restrict-under-16',
    'uz-Latn',
    'Ijtimoiy tarmoqlar 16 yoshdan kichik foydalanuvchilarga cheklov qoʻyishi kerakmi?',
    'Bir qator davlatlar uyqu buzilishi, qaramlik va oʻsmirlar ruhiy salomatligi xavotirlari sababli ijtimoiy tarmoqlarga 16 yoshdan boshlab kirish cheklovini taklif etmoqda. Qarshilar esa shaxsni tasdiqlovchi qatʼiy tekshiruvlarsiz bu taqiq ishlamasligini, bunday tekshiruvlar esa umumiy maxfiylikka xavf solishi va chekka hududlardagi yoshlarni foydali hamjamiyatlardan uzib qoʻyishini taʼkidlaydi.',
    'Ijtimoiy tarmoqlar 16 yoshga toʻlmagan foydalanuvchilar uchun akkaunt ochishni cheklashi kerak',
    'Ijtimoiy tarmoqlar 16 yoshdan kichiklarni taqiqlamasligi, balki yoshga mos xavfsiz dizayn yaratishi kerak',
    '["yoshni tasdiqlash","ehtiyotkorlik tamoyili","yoshlarning axborot olishi","maxfiylik murosalari","platforma dizayni"]'::jsonb
  ),
  (
    'social-media-restrict-under-16',
    'uz-Cyrl',
    'Ижтимоий тармоқлар 16 ёшдан кичик фойдаланувчиларга чеклов қўйиши керакми?',
    'Бир қатор давлатлар уйқу бузилиши, қарамлик ва ўсмирлар руҳий саломатлиги хавотирлари сабабли ижтимоий тармоқларга 16 ёшдан бошлаб кириш чекловини таклиф этмоқда. Қаршилар эса шахсни тасдиқловчи қатъий текширувларсиз бу тақиқ ишламаслигини, бундай текширувлар эса умумий махфийликка хавф солиши ва чекка ҳудудлардаги ёшларни фойдали ҳамжамиятлардан узиб қўйишини таъкидлайди.',
    'Ижтимоий тармоқлар 16 ёшга тўлмаган фойдаланувчилар учун аккаунт очишни чеклаши керак',
    'Ижтимоий тармоқлар 16 ёшдан кичикларни тақиқламаслиги, балки ёшга мос хавфсиз дизайн яратиши керак',
    '["ёшни тасдиқлаш","эҳтиёткорлик тамойили","ёшларнинг ахборот олиши","махфийлик муросалари","платформа дизайни"]'::jsonb
  ),
  (
    'remote-work-early-career-growth',
    'uz-Latn',
    'Masofaviy ish faoliyatini endi boshlagan mutaxassislar oʻsishiga yordam beradimi yoki zarar qiladimi?',
    'Masofaviy va gibrid ish tartibi yosh mutaxassislarga geografik erkinlik hamda yoʻl xarajatlaridan tejash imkonini berdi. Shu bilan birga, rahbarlar va tadqiqotchilar jonli muloqot kamayishi norasmiy ustozlik, amaliy tajriba orttirish va jamoada koʻrinish olishni sekinlashtiradimi-yoʻqmi, degan savol yuzasidan bahslashmoqda.',
    'Masofaviy ish ofisda ishlashga nisbatan yosh mutaxassislarning kasbiy oʻsishiga zarar yetkazadi',
    'Masofaviy ish imkoniyat va mustaqillikni kengaytirish orqali yosh mutaxassislarning oʻsishiga yordam beradi',
    '["amaliy tajriba","norasmiy ustozlik","hududiy imkoniyat","yaqinlik ustunligi","yozma muloqot"]'::jsonb
  ),
  (
    'remote-work-early-career-growth',
    'uz-Cyrl',
    'Масофавий иш фаолиятини энди бошлаган мутахассислар ўсишига ёрдам берадими ёки зарар қиладими?',
    'Масофавий ва гибрид иш тартиби ёш мутахассисларга географик эркинлик ҳамда йўл харажатларидан тежаш имконини берди. Шу билан бирга, раҳбарлар ва тадқиқотчилар жонли мулоқот камайиши норасмий устозлик, амалий тажриба орттириш ва жамоада кўриниш олишни секинлаштирадими-йўқми, деган савол юзасидан баҳслашмоқда.',
    'Масофавий иш офисда ишлашга нисбатан ёш мутахассисларнинг касбий ўсишига зарар етказади',
    'Масофавий иш имконият ва мустақилликни кенгайтириш орқали ёш мутахассисларнинг ўсишига ёрдам беради',
    '["амалий тажриба","норасмий устозлик","ҳудудий имконият","яқинлик устунлиги","ёзма мулоқот"]'::jsonb
  ),
  (
    'four-day-workweek',
    'uz-Latn',
    'Kompaniyalar toʻrt kunlik ish haftasiga oʻtishi kerakmi?',
    'Toʻrt kunlik ish haftasi tajribalari odatda 100-80-100 modeliga asoslanadi: 100% maosh, 80% ish vaqti va ortiqcha majlislarni qisqartirish hisobiga 100% natija. Tarafdorlar charchoq kamayishi va unumdorlik saqlanishini taʼkidlasa, tanqidchilar bu tizim uzluksiz xizmat va kam foydali sohalarda qay darajada ishlashini savol ostiga qoʻyadi.',
    'Kompaniyalar maoshni kamaytirmagan holda toʻrt kunlik ish haftasini joriy etishi kerak',
    'Kompaniyalar toʻrt kunlik tizim oʻrniga besh kunlik standart ish haftasini saqlab qolishi kerak',
    '["100-80-100 modeli","mehnat unumdorligi","smena qamrovi","ish jadallashuvi","raqobatbardoshlik"]'::jsonb
  ),
  (
    'four-day-workweek',
    'uz-Cyrl',
    'Компаниялар тўрт кунлик иш ҳафтасига ўтиши керакми?',
    'Тўрт кунлик иш ҳафтаси тажрибалари одатда 100-80-100 моделига асосланади: 100% маош, 80% иш вақти ва ортиқча мажлисларни қисқартириш ҳисобига 100% натижа. Тарафдорлар чарчоқ камайиши ва унумдорлик сақланишини таъкидласа, танқидчилар бу тизим узлуксиз хизмат ва кам фойдали соҳаларда қай даражада ишлашини савол остига қўяди.',
    'Компаниялар маошни камайтирмаган ҳолда тўрт кунлик иш ҳафтасини жорий этиши керак',
    'Компаниялар тўрт кунлик тизим ўрнига беш кунлик стандарт иш ҳафтасини сақлаб қолиши керак',
    '["100-80-100 модели","меҳнат унумдорлиги","смена қамрови","иш жадаллашуви","рақобатбардошлик"]'::jsonb
  ),
  (
    'cities-restrict-private-cars-downtown',
    'uz-Latn',
    'Shaharlar markaziy koʻchalarida shaxsiy avtomobillar harakatini cheklashi kerakmi?',
    'Koʻplab shaharlar havo ifloslanishi, shovqin va yoʻl-transport hodisalarini kamaytirish uchun markazda piyodalar hududlari va avtomobil cheklovlarini joriy etmoqda. Bahslar bunday cheklovlar mahalliy savdo, chekka hududdan qatnovchilar, ustalar hamda harakatlanish imkoniyati cheklangan aholiga qanday taʼsir qilishi atrofida kechmoqda.',
    'Shaharlar markaziy hududlarda shaxsiy avtomobillar harakatini cheklashi kerak',
    'Shaharlar markazda shaxsiy avtomobillar uchun kirish imkoniyatini cheklash oʻrniga uni saqlab qolishi kerak',
    '["tirbandlik yuki","jamoat transporti tayyorligi","piyodalar xavfsizligi","harakatlanish imkoniyati","shahar savdosi"]'::jsonb
  ),
  (
    'cities-restrict-private-cars-downtown',
    'uz-Cyrl',
    'Шаҳарлар марказий кўчаларида шахсий автомобиллар ҳаракатини чеклаши керакми?',
    'Кўплаб шаҳарлар ҳаво ифлосланиши, шовқин ва йўл-транспорт ҳодисаларини камайтириш учун марказда пиёдалар ҳудудлари ва автомобил чекловларини жорий этмоқда. Баҳслар бундай чекловлар маҳаллий савдо, чекка ҳудуддан қатновчилар, усталар ҳамда ҳаракатланиш имконияти чекланган аҳолига қандай таъсир қилиши атрофида кечмоқда.',
    'Шаҳарлар марказий ҳудудларда шахсий автомобиллар ҳаракатини чеклаши керак',
    'Шаҳарлар марказда шахсий автомобиллар учун кириш имкониятини чеклаш ўрнига уни сақлаб қолиши керак',
    '["тирбандлик юки","жамоат транспорти тайёрлиги","пиёдалар хавфсизлиги","ҳаракатланиш имконияти","шаҳар савдоси"]'::jsonb
  ),
  (
    'social-media-legal-liability-teen-harm',
    'uz-Latn',
    'Ijtimoiy tarmoq platformalari oʻsmirlarga yetkazilgan zarar uchun qonunan javobgar boʻlishi kerakmi?',
    'Sud daʼvolari va yangi qonunlar tobora koʻproq foydalanuvchilar postlariga emas, balki cheksiz lenta, avtomatik ijro va jalb etishni oshiruvchi tavsiya algoritmlariga qaratilmoqda. Bahs platformalarni oldindan koʻrish mumkin boʻlgan dizayn zararlari uchun javobgar qilish hamda vositachi himoyasi, soʻz erkinligi va aniq sabab-oqibat mezonlarini saqlash oʻrtasida kechadi.',
    'Ijtimoiy tarmoqlar oʻz dizayni tufayli oʻsmirlarga yetkaziladigan kutilgan zararlar uchun qonuniy javobgar boʻlishi kerak',
    'Ijtimoiy tarmoqlar oʻsmirlar internetda duch keladigan zararlar uchun keng qonuniy javobgarlikka tortilmasligi kerak',
    '["vositachi daxlsizligi","dizayn nuqsoni","sabab-oqibat mezonlari","senzura xavfi","xavfsizlik majburiyati"]'::jsonb
  ),
  (
    'social-media-legal-liability-teen-harm',
    'uz-Cyrl',
    'Ижтимоий тармоқ платформалари ўсмирларга етказилган зарар учун қонунан жавобгар бўлиши керакми?',
    'Суд даъволари ва янги қонунлар тобора кўпроқ фойдаланувчилар постларига эмас, балки чексиз лента, автоматик ижро ва жалб этишни оширувчи тавсия алгоритмларига қаратилмоқда. Баҳс платформаларни олдиндан кўриш мумкин бўлган дизайн зарарлари учун жавобгар қилиш ҳамда воситачи ҳимояси, сўз эркинлиги ва аниқ сабаб-оқибат мезонларини сақлаш ўртасида кечади.',
    'Ижтимоий тармоқлар ўз дизайни туфайли ўсмирларга етказиладиган кутилган зарарлар учун қонуний жавобгар бўлиши керак',
    'Ижтимоий тармоқлар ўсмирлар интернетда дуч келадиган зарарлар учун кенг қонуний жавобгарликка тортилмаслиги керак',
    '["воситачи дахлсизлиги","дизайн нуқсони","сабаб-оқибат мезонлари","цензура хавфи","хавфсизлик мажбурияти"]'::jsonb
  ),
  (
    'better-respected-or-liked',
    'uz-Latn',
    'Hurmat qozonish afzalmi yoki yoqimli boʻlishmi?',
    'Insoniy munosabatlar va yetakchilik ikki xil ijtimoiy munosabatga tayanadi: halollik, salohiyat va adolatga asoslangan hurmat hamda iliqlik, hamdardlik va shaxsiy yaqinlikka asoslangan yoqimlilik. Ular koʻpincha yonma-yon yursa-da, keskin yoki hammaga yoqmaydigan qarorlar paytida qaysi poydevor muhimroq ekani haqida tanlov yuzaga keladi.',
    'Yoqimli boʻlishdan koʻra hurmat qozonish afzalroq',
    'Hurmat qozonishdan koʻra yoqimli va suyukli boʻlish afzalroq',
    '["salohiyat va iliqlik","axloqiy sobitlik","ijtimoiy uygʻunlik","barqaror ishonch","munosabatlar farovonligi"]'::jsonb
  ),
  (
    'better-respected-or-liked',
    'uz-Cyrl',
    'Ҳурмат қозониш афзалми ёки ёқимли бўлишми?',
    'Инсоний муносабатлар ва етакчилик икки хил ижтимоий муносабатга таянади: ҳалоллик, салоҳият ва адолатга асосланган ҳурмат ҳамда илиқлик, ҳамдардлик ва шахсий яқинликка асосланган ёқимлилик. Улар кўпинча ёнма-ён юрса-да, кескин ёки ҳаммага ёқмайдиган қарорлар пайтида қайси пойдевор муҳимроқ экани ҳақида танлов юзага келади.',
    'Ёқимли бўлишдан кўра ҳурмат қозониш афзалроқ',
    'Ҳурмат қозонишдан кўра ёқимли ва суюкли бўлиш афзалроқ',
    '["салоҳият ва илиқлик","ахлоқий собитлик","ижтимоий уйғунлик","барқарор ишонч","муносабатлар фаровонлиги"]'::jsonb
  ),
  (
    'intent-vs-consequences',
    'uz-Latn',
    'Harakatni baholashda niyat muhimroqmi yoki oqibatmi?',
    'Axloqiy tanlovlar, huquqiy javobgarlik yoki shaxsiy xatti-harakatlarni baholashda odamlar koʻpincha inson nimani koʻzlaganini amalda nima yuz bergani bilan solishtiradi. Niyatga tayangan qarashlar masʼuliyat va ichki motivni ustun qoʻysa, oqibatga tayangan qarashlar yaxshi niyatdan qatʼi nazar haqiqiy foyda va zararni birinchi oʻringa chiqaradi.',
    'Harakatga baho berishda oqibatdan koʻra niyat muhimroq',
    'Harakatga baho berishda niyatdan koʻra amaliy oqibat muhimroq',
    '["axloqiy tasodif","niyat va natija","qasd va ehtiyotsizlik","kutilgan zarar","masʼuliyat"]'::jsonb
  ),
  (
    'intent-vs-consequences',
    'uz-Cyrl',
    'Ҳаракатни баҳолашда ният муҳимроқми ёки оқибатми?',
    'Ахлоқий танловлар, ҳуқуқий жавобгарлик ёки шахсий хатти-ҳаракатларни баҳолашда одамлар кўпинча инсон нимани кўзлаганини амалда нима юз бергани билан солиштиради. Ниятга таянган қарашлар масъулият ва ички мотивни устун қўйса, оқибатга таянган қарашлар яхши ниятдан қатъи назар ҳақиқий фойда ва зарарни биринчи ўринга чиқаради.',
    'Ҳаракатга баҳо беришда оқибатдан кўра ният муҳимроқ',
    'Ҳаракатга баҳо беришда ниятдан кўра амалий оқибат муҳимроқ',
    '["ахлоқий тасодиф","ният ва натижа","қасд ва эҳтиётсизлик","кутилган зарар","масъулият"]'::jsonb
  ),
  (
    'open-source-frontier-ai-weights',
    'uz-Latn',
    'Eng ilgʻor SI modellarining vaznlari ochiq manba sifatida eʼlon qilinishi kerakmi?',
    'Oʻqitilgan model vaznlarini ochiq eʼlon qilish mustaqil tadqiqotchilar, startaplar va jamoat muassasalariga ilgʻor SI tizimlarini tekshirish hamda rivojlantirish imkonini beradi. Biroq vaznlar bir marta tarqatilgach, ularni ortga qaytarib boʻlmaydi; bu esa xavfsizlik cheklovlarini olib tashlash va suiisteʼmol xavfi haqida jiddiy xavotirlar uygʻotadi.',
    'Shaffoflik, raqobat va jamoatchilik tekshiruvini kuchaytirish uchun ilgʻor SI modellari vaznlari ochiq eʼlon qilinishi kerak',
    'Ilgʻor SI modellari vaznlari mustaqil xavfsizlik talablari tasdiqlanmaguncha nazorat ostida qolishi kerak',
    '["ochiq vaznlar","qaytarib boʻlmaslik","mustaqil audit","bozor monopoliyasi","ikki maqsadli xavf"]'::jsonb
  ),
  (
    'open-source-frontier-ai-weights',
    'uz-Cyrl',
    'Энг илғор СИ моделларининг вазнлари очиқ манба сифатида эълон қилиниши керакми?',
    'Ўқитилган модел вазнларини очиқ эълон қилиш мустақил тадқиқотчилар, стартаплар ва жамоат муассасаларига илғор СИ тизимларини текшириш ҳамда ривожлантириш имконини беради. Бироқ вазнлар бир марта тарқатилгач, уларни ортга қайтариб бўлмайди; бу эса хавфсизлик чекловларини олиб ташлаш ва суиистеъмол хавфи ҳақида жиддий хавотирлар уйғотади.',
    'Шаффофлик, рақобат ва жамоатчилик текширувини кучайтириш учун илғор СИ моделлари вазнлари очиқ эълон қилиниши керак',
    'Илғор СИ моделлари вазнлари мустақил хавфсизлик талаблари тасдиқланмагунча назорат остида қолиши керак',
    '["очиқ вазнлар","қайтариб бўлмаслик","мустақил аудит","бозор монополияси","икки мақсадли хавф"]'::jsonb
  ),
  (
    'mandatory-ai-content-watermarking',
    'uz-Latn',
    'Platformalarga SI yaratgan media kontentga majburiy suv belgisi qoʻyish talabi yuklanishi kerakmi?',
    'Sunʼiy ravishda yaratilgan tasvir, ovoz va videolarni haqiqiy kadrdan ajratish tobora qiyinlashmoqda. Kriptografik kelib chiqish belgilari va koʻzga koʻrinmas suv belgilari sintetik kontentni ajratishga yordam berishi mumkin, ammo tanqidchilar ularni kesish, qayta saqlash yoki noqonuniy vositalar orqali osongina chetlab oʻtish mumkinligini taʼkidlaydi.',
    'Qonunchilik yirik SI platformalaridan sintetik mediaga standart kelib chiqish belgisini joylashtirishni talab qilishi kerak',
    'Majburiy suv belgisi texnik jihatdan zaif boʻlib, belgisiz soxta kontentga nisbatan yolgʻon ishonch uygʻotadi',
    '["kontent kelib chiqishi","kriptografik imzo","belgini oʻchirish","media savodxonlik","ijro boʻshliqlari"]'::jsonb
  ),
  (
    'mandatory-ai-content-watermarking',
    'uz-Cyrl',
    'Платформаларга СИ яратган медиа контентига мажбурий сув белгиси қўйиш талаби юкланиши керакми?',
    'Сунъий равишда яратилган тасвир, овоз ва видеоларни ҳақиқий кадрдан ажратиш тобора қийинлашмоқда. Криптографик келиб чиқиш белгилари ва кўзга кўринмас сув белгилари синтетик контентни ажратишга ёрдам бериши мумкин, аммо танқидчилар уларни кесиш, қайта сақлаш ёки ноқонуний воситалар орқали осонгина четлаб ўтиш мумкинлигини таъкидлайди.',
    'Қонунчилик йирик СИ платформаларидан синтетик медиага стандарт келиб чиқиш белгисини жойлаштиришни талаб қилиши керак',
    'Мажбурий сув белгиси техник жиҳатдан заиф бўлиб, белгисиз сохта контентга нисбатан ёлғон ишонч уйғотади',
    '["контент келиб чиқиши","криптографик имзо","белгини ўчириш","медиа саводхонлик","ижро бўшлиқлари"]'::jsonb
  ),
  (
    'right-to-repair-consumer-electronics',
    'uz-Latn',
    'Elektronika ishlab chiqaruvchilariga taʼmirlash huquqini taʼminlash qonunan majburiy boʻlishi kerakmi?',
    'Zamonaviy smartfon, noutbuk va maishiy texnikalarda maxsus vintlar, yelimlangan batareyalar va qismlarni dasturiy bogʻlash koʻpayib, taʼmirni faqat rasmiy markazlar bilan cheklamoqda. Taʼmirlash huquqi qonunlari ishlab chiqaruvchilardan ehtiyot qismlar, asboblar va yoʻriqnomalarni egalari hamda mustaqil ustalarga taqdim etishni talab qiladi.',
    'Ishlab chiqaruvchilar mustaqil taʼmirlash uchun ehtiyot qismlar, qoʻllanmalar va diagnostika vositalarini taqdim etishga majbur boʻlishi kerak',
    'Ishlab chiqaruvchilar xavfsizlik, himoya va ixcham dizayn uchun taʼmirni cheklash erkinligini saqlab qolishi kerak',
    '["sunʼiy eskirish","qismlarni bloklash","elektron chiqindi","qurilma xavfsizligi","dizayn murosalari"]'::jsonb
  ),
  (
    'right-to-repair-consumer-electronics',
    'uz-Cyrl',
    'Электроника ишлаб чиқарувчиларига таъмирлаш ҳуқуқини таъминлаш қонунан мажбурий бўлиши керакми?',
    'Замонавий смартфон, ноутбук ва маиший техникаларда махсус винтлар, елимланган батареялар ва қисмларни дастурий боғлаш кўпайиб, таъмирни фақат расмий марказлар билан чекламоқда. Таъмирлаш ҳуқуқи қонунлари ишлаб чиқарувчилардан эҳтиёт қисмлар, асбоблар ва йўриқномаларни эгалари ҳамда мустақил усталарга тақдим этишни талаб қилади.',
    'Ишлаб чиқарувчилар мустақил таъмирлаш учун эҳтиёт қисмлар, қўлланмалар ва диагностика воситаларини тақдим этишга мажбур бўлиши керак',
    'Ишлаб чиқарувчилар хавфсизлик, ҳимоя ва ихчам дизайн учун таъмирни чеклаш эркинлигини сақлаб қолиши керак',
    '["сунъий эскириш","қисмларни блоклаш","электрон чиқинди","қурилма хавфсизлиги","дизайн муросалари"]'::jsonb
  ),
  (
    'end-to-end-encryption-law-enforcement',
    'uz-Latn',
    'Messenjerlar maxfiy kirish tuynugisiz toʻliq shifrlashni saqlab qolishi kerakmi?',
    'Oxirigacha shifrlash yozishmalarni faqat muloqot ishtirokchilari oʻqiy olishini taʼminlab, jurnalistlar, biznes va oddiy fuqarolarni noqonuniy kuzatuvdan himoya qiladi. Huquq-tartibot idoralari esa bu tizim ogʻir jinoyatlarni tergov qilishni qiyinlashtirishini aytib, qonuniy kirish yoki qurilma ichidagi tekshiruv mexanizmlarini taklif qilmoqda.',
    'Messenjerlar hech qanday qonuniy kirish tuynugisiz qatʼiy oxirigacha shifrlashni saqlab qolishi kerak',
    'Messenjerlar ogʻir jinoyatlar tergovi uchun nazorat qilinadigan qonuniy kirish yoki qurilmadagi xavfsizlik tekshiruvini joriy etishi kerak',
    '["kriptografik butunlik","qurilmada skanerlash","qonuniy kirish","hujum zaifligi","fuqarolik erkinliklari"]'::jsonb
  ),
  (
    'end-to-end-encryption-law-enforcement',
    'uz-Cyrl',
    'Мессенжерлар махфий кириш туйнугисиз тўлиқ шифрлашни сақлаб қолиши керакми?',
    'Охиригача шифрлаш ёзишмаларни фақат мулоқот иштирокчилари ўқий олишини таъминлаб, журналистлар, бизнес ва оддий фуқароларни ноқонуний кузатувдан ҳимоя қилади. Ҳуқуқ-тартибот идоралари эса бу тизим оғир жиноятларни тергов қилишни қийинлаштиришини айтиб, қонуний кириш ёки қурилма ичидаги текширув механизмларини таклиф қилмоқда.',
    'Мессенжерлар ҳеч қандай қонуний кириш туйнугисиз қатъий охиригача шифрлашни сақлаб қолиши керак',
    'Мессенжерлар оғир жиноятлар тергови учун назорат қилинадиган қонуний кириш ёки қурилмадаги хавфсизлик текширувини жорий этиши керак',
    '["криптографик бутунлик","қурилмада сканерлаш","қонуний кириш","ҳужум заифлиги","фуқаролик эркинликлари"]'::jsonb
  ),
  (
    'algorithmic-feeds-chronological-default',
    'uz-Latn',
    'Yirik ijtimoiy tarmoqlar algoritmik lenta oʻrniga xronologik tartibni asosiy qilib qoʻyishi kerakmi?',
    'Algoritmik lentalar eʼtiborni ushlab qolish uchun postlarni saralab, yangi mualliflarni kashf etishga yordam beradi, biroq keskin bahslar va toʻxtovsiz varaqlashni ham kuchaytiradi. Xronologik lenta esa faqat foydalanuvchi ongli ravishda obuna boʻlgan sahifalarning postlarini vaqt tartibida koʻrsatadi.',
    'Yirik ijtimoiy tarmoqlar asosiy rejim sifatida xronologik lentani tanlashi va algoritmik saralashni ixtiyoriy qilishi kerak',
    'Algoritmik saralash kashfiyotni yaxshilagani va axborot shovqinini kamaytirgani uchun asosiy tartib boʻlib qolishi kerak',
    '["jalb etish optimizatsiyasi","axborot koʻpligi","mualliflarni kashf etish","tanlov arxitekturasi","diqqat iqtisodiyoti"]'::jsonb
  ),
  (
    'algorithmic-feeds-chronological-default',
    'uz-Cyrl',
    'Йирик ижтимоий тармоқлар алгоритмик лента ўрнига хронологик тартибни асосий қилиб қўйиши керакми?',
    'Алгоритмик ленталар эътиборни ушлаб қолиш учун постларни саралаб, янги муаллифларни кашф этишга ёрдам беради, бироқ кескин баҳслар ва тўхтовсиз варақлашни ҳам кучайтиради. Хронологик лента эса фақат фойдаланувчи онгли равишда обуна бўлган саҳифаларнинг постларини вақт тартибида кўрсатади.',
    'Йирик ижтимоий тармоқлар асосий режим сифатида хронологик лентани танлаши ва алгоритмик саралашни ихтиёрий қилиши керак',
    'Алгоритмик саралаш кашфиётни яхшилагани ва ахборот шовқинини камайтиргани учун асосий тартиб бўлиб қолиши керак',
    '["жалб этиш оптимизацияси","ахборот кўплиги","муаллифларни кашф этиш","танлов архитектураси","диққат иқтисодиёти"]'::jsonb
  ),
  (
    'ai-tutors-in-k12-classrooms',
    'uz-Latn',
    'Davlat maktablari asosiy fanlarga SI repetitorlarini joriy etishi kerakmi?',
    'Yakkama-yakka repetitorlik oʻqish natijalarini sezilarli oshiradi, ammo davlat maktablari byudjeti buni hammaga yetkaza olmaydi. Moslashuvchan SI repetitorlari tezkor yoʻnaltirish va koʻp tilli tushuntirish bera oladi, biroq ortiqcha tayanish, xato tushuntirishlar, oʻquvchi maʼlumotlari maxfiyligi hamda ustoz-shogird aloqasi susayishi xavfini ham tugʻdiradi.',
    'Davlat maktablari bilimlardagi boʻshliqlarni yopish uchun nazorat ostidagi SI repetitorlarini joriy etishi kerak',
    'Davlat maktablari mustaqil fikrlash va jonli ustozlikni asrash uchun SI repetitorlarini asosiy darslardan uzoq tutishi kerak',
    '["individual oʻzlashtirish","fikrlashni avtomatga topshirish","samarali izlanish","oʻquvchi maxfiyligi","oʻqituvchiga koʻmak"]'::jsonb
  ),
  (
    'ai-tutors-in-k12-classrooms',
    'uz-Cyrl',
    'Давлат мактаблари асосий фанларга СИ репетиторларини жорий этиши керакми?',
    'Яккама-якка репетиторлик ўқиш натижаларини сезиларли оширади, аммо давлат мактаблари бюджети буни ҳаммага етказа олмайди. Мослашувчан СИ репетиторлари тезкор йўналтириш ва кўп тилли тушунтириш бера олади, бироқ ортиқча таяниш, хато тушунтиришлар, ўқувчи маълумотлари махфийлиги ҳамда устоз-шогирд алоқаси сусайиши хавфини ҳам туғдиради.',
    'Давлат мактаблари билимлардаги бўшлиқларни ёпиш учун назорат остидаги СИ репетиторларини жорий этиши керак',
    'Давлат мактаблари мустақил фикрлаш ва жонли устозликни асраш учун СИ репетиторларини асосий дарслардан узоқ тутиши керак',
    '["индивидуал ўзлаштириш","фикрлашни автоматга топшириш","самарали изланиш","ўқувчи махфийлиги","ўқитувчига кўмак"]'::jsonb
  ),
  (
    'mandatory-financial-literacy-high-school',
    'uz-Latn',
    'Yuqori sinflarda shaxsiy moliyaviy savodxonlik majburiy fan boʻlishi kerakmi?',
    'Yoshlar maktabni bitiriboq taʼlim krediti, bank kartalari, raqamli qarzlar va jamgʻarma bilan bogʻliq murakkab qarorlarga duch keladi. Tarafdorlar majburiy dars qimmat xatolarning oldini oladi desa, tanqidchilar darsdagi nazariya tez unutilishi, asosiy fanlar vaqtini olishi va past daromad muammosini hal qilmasligini taʼkidlaydi.',
    'Yuqori sinflarda shaxsiy moliyaviy savodxonlik alohida majburiy fan sifatida oʻqitilishi kerak',
    'Moliyaviy savodxonlik majburiy bitiruv talabi emas, balki ixtiyoriy yoki qisqa integratsiyalangan mavzu boʻlib qolishi kerak',
    '["murakkab foiz","dastur tigʻizligi","oʻz vaqtida oʻrganish","xatti-harakat xatolari","tizimli kambagʻallik"]'::jsonb
  ),
  (
    'mandatory-financial-literacy-high-school',
    'uz-Cyrl',
    'Юқори синфларда шахсий молиявий саводхонлик мажбурий фан бўлиши керакми?',
    'Ёшлар мактабни битирибоқ таълим кредити, банк карталари, рақамли қарзлар ва жамғарма билан боғлиқ мураккаб қарорларга дуч келади. Тарафдорлар мажбурий дарс қиммат хатоларнинг олдини олади деса, танқидчилар дарсдаги назария тез унутилиши, асосий фанлар вақтини олиши ва паст даромад муаммосини ҳал қилмаслигини таъкидлайди.',
    'Юқори синфларда шахсий молиявий саводхонлик алоҳида мажбурий фан сифатида ўқитилиши керак',
    'Молиявий саводхонлик мажбурий битирув талаби эмас, балки ихтиёрий ёки қисқа интеграцияланган мавзу бўлиб қолиши керак',
    '["мураккаб фоиз","дастур тиғизлиги","ўз вақтида ўрганиш","хатти-ҳаракат хатолари","тизимли камбағаллик"]'::jsonb
  ),
  (
    'letter-grades-vs-narrative-feedback',
    'uz-Latn',
    'Maktablar anʼanaviy baholar oʻrniga matnli tavsifiy baholashga oʻtishi kerakmi?',
    'Anʼanaviy baholar (masalan, 1–5 yoki A–F) attestat, stipendiya va universitetga kirish uchun qisqa, taqqoslash oson boʻlgan koʻrsatkich beradi. Matnli tavsifiy baholash esa oʻquvchi qaysi koʻnikmani egallagani va nimani yaxshilashi kerakligini batafsil yozib, ichki qiziqishni oshirishga intiladi, ammo taqqoslash va oʻqituvchi yuklamasini murakkablashtiradi.',
    'Maktablar anʼanaviy baholarni koʻnikmaga asoslangan matnli tavsifiy baholash bilan almashtirishi kerak',
    'Aniqlik, adolat va taqqoslash imkonini saqlash uchun maktablar anʼanaviy baholarni izohlar bilan birga saqlab qolishi kerak',
    '["ichki motivatsiya","baholar shishishi","oʻqituvchi yuklamasi","taqqoslanuvchanlik","aniq fikr-mulohaza"]'::jsonb
  ),
  (
    'letter-grades-vs-narrative-feedback',
    'uz-Cyrl',
    'Мактаблар анъанавий баҳолар ўрнига матнли тавсифий баҳолашга ўтиши керакми?',
    'Анъанавий баҳолар (масалан, 1–5 ёки A–F) аттестат, стипендия ва университетга кириш учун қисқа, таққослаш осон бўлган кўрсаткич беради. Матнли тавсифий баҳолаш эса ўқувчи қайси кўникмани эгаллагани ва нимани яхшилаши кераклигини батафсил ёзиб, ички қизиқишни оширишга интилади, аммо таққослаш ва ўқитувчи юкламасини мураккаблаштиради.',
    'Мактаблар анъанавий баҳоларни кўникмага асосланган матнли тавсифий баҳолаш билан алмаштириши керак',
    'Аниқлик, адолат ва таққослаш имконини сақлаш учун мактаблар анъанавий баҳоларни изоҳлар билан бирга сақлаб қолиши керак',
    '["ички мотивация","баҳолар шишиши","ўқитувчи юкламаси","таққосланувчанлик","аниқ фикр-мулоҳаза"]'::jsonb
  ),
  (
    'coding-required-like-mathematics',
    'uz-Latn',
    'Dasturlash ham matematika kabi majburiy asosiy fan boʻlishi kerakmi?',
    'Dasturiy taʼminot fan, moliya, media va davlat infratuzilmasining asosiga aylangani sababli dasturlashni ixtiyoriy mashgʻulotdan majburiy savodxonlik darajasiga koʻtarish taklif qilinmoqda. Tanqidchilar esa SI kod yozishni tez oʻzgartirayotganini aytib, dasturlash asosiy oʻqish, matematika yoki sanʼat darslari hisobidan oʻtilmasligi kerakligini taʼkidlaydi.',
    'Kompyuter dasturlash oʻrta taʼlimda matematika kabi majburiy asosiy fan boʻlishi kerak',
    'Dasturlash ixtiyoriy fan boʻlib qolishi, maktablar esa asosiy matematika, mantiq va savodxonlikka ustuvorlik berishi kerak',
    '["algoritmik fikrlash","SI kod yaratishi","raqamli tengsizlik","vaqt tanlovi","asosiy savodxonlik"]'::jsonb
  ),
  (
    'coding-required-like-mathematics',
    'uz-Cyrl',
    'Дастурлаш ҳам математика каби мажбурий асосий фан бўлиши керакми?',
    'Дастурий таъминот фан, молия, медиа ва давлат инфратузилмасининг асосига айлангани сабабли дастурлашни ихтиёрий машғулотдан мажбурий саводхонлик даражасига кўтариш таклиф қилинмоқда. Танқидчилар эса СИ код ёзишни тез ўзгартираётганини айтиб, дастурлаш асосий ўқиш, математика ёки санъат дарслари ҳисобидан ўтилмаслиги кераклигини таъкидлайди.',
    'Компьютер дастурлаш ўрта таълимда математика каби мажбурий асосий фан бўлиши керак',
    'Дастурлаш ихтиёрий фан бўлиб қолиши, мактаблар эса асосий математика, мантиқ ва саводхонликка устуворлик бериши керак',
    '["алгоритмик фикрлаш","СИ код яратиши","рақамли тенгсизлик","вақт танлови","асосий саводхонлик"]'::jsonb
  ),
  (
    'legacy-admissions-higher-education',
    'uz-Latn',
    'Universitetlar bitiruvchilarning farzandlariga beriladigan qabul imtiyozlarini bekor qilishi kerakmi?',
    'Koʻplab nufuzli xususiy universitetlar bitiruvchilarning farzandlariga qabulda ustunlik beradi va buni hamjamiyat bogʻliqligi hamda stipendiyalarni moliyalashtiruvchi xayriyalar bilan izohlaydi. Qarshilar esa bu amaliyot merosiy imtiyozni mustahkamlab, bilimga asoslangan adolat tamoyiliga putur yetkazishini aytadi.',
    'Universitetlar bilimga asoslangan adolat va ijtimoiy tenglikni saqlash uchun bitiruvchi farzandlariga imtiyozni bekor qilishi kerak',
    'Xususiy universitetlar xayriya va stipendiyalarni qoʻllab-quvvatlash uchun bitiruvchi aloqalarini hisobga olish huquqini saqlab qolishi kerak',
    '["meritokratiya","ijtimoiy harakatchanlik","bitiruvchilar xayriyasi","oliygoh mustaqilligi","moliyaviy yordam"]'::jsonb
  ),
  (
    'legacy-admissions-higher-education',
    'uz-Cyrl',
    'Университетлар битирувчиларнинг фарзандларига бериладиган қабул имтиёзларини бекор қилиши керакми?',
    'Кўплаб нуфузли хусусий университетлар битирувчиларнинг фарзандларига қабулда устунлик беради ва буни ҳамжамият боғлиқлиги ҳамда стипендияларни молиялаштирувчи хайриялар билан изоҳлайди. Қаршилар эса бу амалиёт меросий имтиёзни мустаҳкамлаб, билимга асосланган адолат тамойилига путур етказишини айтади.',
    'Университетлар билимга асосланган адолат ва ижтимоий тенгликни сақлаш учун битирувчи фарзандларига имтиёзни бекор қилиши керак',
    'Хусусий университетлар хайрия ва стипендияларни қўллаб-қувватлаш учун битирувчи алоқаларини ҳисобга олиш ҳуқуқини сақлаб қолиши керак',
    '["меритократия","ижтимоий ҳаракатчанлик","битирувчилар хайрияси","олийгоҳ мустақиллиги","молиявий ёрдам"]'::jsonb
  ),
  (
    'opt-out-organ-donation-policy',
    'uz-Latn',
    'Davlatlar organ donorligida sukut boʻyicha rozilik tizimini joriy etishi kerakmi?',
    'Transplantatsiya uchun organlarga ehtiyoj doim taklifdan yuqori boʻlib, kutish navbatidagi koʻplab bemorlar hayotdan koʻz yummoqda. Sukut boʻyicha rozilik tizimida voyaga yetgan fuqaro rad etishni rasman qayd etmasa, potensial donor hisoblanadi; ixtiyoriy qoʻshilish tizimida esa inson yoki yaqinlarining aniq roziligi talab qilinadi.',
    'Davlatlar oson rad etish reyestri bilan birga sukut boʻyicha organ donorligi tizimini joriy etishi kerak',
    'Tana ustidan rozilik taxmin qilinmasligi uchun organ donorligi qatʼiy ravishda aniq rozilik asosida qolishi kerak',
    '["taxminiy rozilik","tana daxlsizligi","tanlov arxitekturasi","oila qarori","tibbiy infratuzilma"]'::jsonb
  ),
  (
    'opt-out-organ-donation-policy',
    'uz-Cyrl',
    'Давлатлар орган донорлигида сукут бўйича розилик тизимини жорий этиши керакми?',
    'Трансплантация учун органларга эҳтиёж доим таклифдан юқори бўлиб, кутиш навбатидаги кўплаб беморлар ҳаётдан кўз юммоқда. Сукут бўйича розилик тизимида вояга етган фуқаро рад этишни расман қайд этмаса, потенциал донор ҳисобланади; ихтиёрий қўшилиш тизимида эса инсон ёки яқинларининг аниқ розилиги талаб қилинади.',
    'Давлатлар осон рад этиш реестри билан бирга сукут бўйича орган донорлиги тизимини жорий этиши керак',
    'Тана устидан розилик тахмин қилинмаслиги учун орган донорлиги қатъий равишда аниқ розилик асосида қолиши керак',
    '["тахминий розилик","тана дахлсизлиги","танлов архитектураси","оила қарори","тиббий инфратузилма"]'::jsonb
  ),
  (
    'human-gene-editing-prevent-disease',
    'uz-Latn',
    'Ogʻir irsiy kasalliklarning oldini olish uchun naslga oʻtuvchi gen tahririga ruxsat berish kerakmi?',
    'CRISPR kabi texnologiyalar embrion yoki jinsiy hujayralardagi DNKni oʻzgartirib, bu oʻzgarishni kelajak avlodlarga oʻtkazishi mumkin. Faqat bitta bemorni davolovchi somatik terapiyadan farqli ravishda, naslga oʻtuvchi tahrir xavfsizlik, kelajak avlod roziligi hamda davolash va sunʼiy kuchaytirish oʻrtasidagi chegara haqida chuqur axloqiy savollar tugʻdiradi.',
    'Qatʼiy nazorat ostidagi naslga oʻtuvchi gen tahririga faqat ogʻir va davosiz irsiy kasalliklarning oldini olish uchun ruxsat berilishi kerak',
    'Avlodlararo xavflar va sunʼiy saralashga oʻtib ketish ehtimoli sababli naslga oʻtuvchi gen tahriri taqiqlangan holda qolishi kerak',
    '["irsiy va somatik tahrir","avlodlararo rozilik","kutilmagan mutatsiya","davolash va kuchaytirish","ehtiyotkorlik tamoyili"]'::jsonb
  ),
  (
    'human-gene-editing-prevent-disease',
    'uz-Cyrl',
    'Оғир ирсий касалликларнинг олдини олиш учун наслга ўтувчи ген таҳририга рухсат бериш керакми?',
    'CRISPR каби технологиялар эмбрион ёки жинсий ҳужайралардаги ДНКни ўзгартириб, бу ўзгаришни келажак авлодларга ўтказиши мумкин. Фақат битта беморни даволовчи соматик терапиядан фарқли равишда, наслга ўтувчи таҳрир хавфсизлик, келажак авлод розилиги ҳамда даволаш ва сунъий кучайтириш ўртасидаги чегара ҳақида чуқур ахлоқий саволлар туғдиради.',
    'Қатъий назорат остидаги наслга ўтувчи ген таҳририга фақат оғир ва давосиз ирсий касалликларнинг олдини олиш учун рухсат берилиши керак',
    'Авлодлараро хавфлар ва сунъий саралашга ўтиб кетиш эҳтимоли сабабли наслга ўтувчи ген таҳрири тақиқланган ҳолда қолиши керак',
    '["ирсий ва соматик таҳрир","авлодлараро розилик","кутилмаган мутация","даволаш ва кучайтириш","эҳтиёткорлик тамойили"]'::jsonb
  ),
  (
    'animal-testing-biomedical-research',
    'uz-Latn',
    'Biotibbiy tadqiqotlarda hayvonlarda tajriba oʻtkazishdan bosqichma-bosqich voz kechish kerakmi?',
    'Hayvon modellari tarixan vaksinalar, jarrohlik usullari va dorilar xavfsizligini tekshirishga xizmat qilgan, ammo har yili millionlab sezgir jonzotlar laboratoriyalarda azob chekadi. Inson organoidlari, chipdagi organlar va kompyuter modellashtirish taraqqiyoti hayvonlarda sinov oʻtkazish hanuz ilmiy yoki axloqiy zaruratmi-yoʻqmi degan savolni oʻrtaga qoʻymoqda.',
    'Hukumatlar va jamgʻarmalar hayvonlarda tajriba oʻtkazishdan inson biologiyasiga mos muqobillar foydasiga voz kechish boʻyicha majburiy muddat belgilashi kerak',
    'Muqobil tizimlar teng xavfsizlikni isbotlamaguncha biotibbiyot murakkab tana jarayonlari uchun hayvon sinovlarini saqlab qolishi zarur',
    '["jonzotlar sezgisi","turlararo farq","organoidlar","yaxlit organizm murakkabligi","3R tamoyili"]'::jsonb
  ),
  (
    'animal-testing-biomedical-research',
    'uz-Cyrl',
    'Биотиббий тадқиқотларда ҳайвонларда тажриба ўтказишдан босқичма-босқич воз кечиш керакми?',
    'Ҳайвон моделлари тарихан вакциналар, жарроҳлик усуллари ва дорилар хавфсизлигини текширишга хизмат қилган, аммо ҳар йили миллионлаб сезгир жонзотлар лабораторияларда азоб чекади. Инсон органоидлари, чипдаги органлар ва компьютер моделлаштириш тараққиёти ҳайвонларда синов ўтказиш ҳануз илмий ёки ахлоқий заруратми-йўқми деган саволни ўртага қўймоқда.',
    'Ҳукуматлар ва жамғармалар ҳайвонларда тажриба ўтказишдан инсон биологиясига мос муқобиллар фойдасига воз кечиш бўйича мажбурий муддат белгилаши керак',
    'Муқобил тизимлар тенг хавфсизликни исботламагунча биотиббиёт мураккаб тана жараёнлари учун ҳайвон синовларини сақлаб қолиши зарур',
    '["жонзотлар сезгиси","турлараро фарқ","органоидлар","яхлит организм мураккаблиги","3R тамойили"]'::jsonb
  ),
  (
    'wealth-cap-extreme-inequality',
    'uz-Latn',
    'Haddan tashqari katta shaxsiy boylikka demokratik cheklov qoʻyish axloqan asoslimi?',
    'Boylikning oʻta tor doirada toʻplanishi oz sonli insonlarga ommaviy axborot vositalari, xayriya, siyosat va kapital taqsimotida ulkan taʼsir beradi. Cheklov tarafdorlari maʼlum chegaradan ortiq boylik hayotiy ehtiyojga xizmat qilmasligini va siyosiy tenglikka tahdid solishini aytsa, tanqidchilar bu mulk erkinligini buzib, uzoq muddatli innovatsiyani susaytirishini taʼkidlaydi.',
    'Demokratik jamiyatlar siyosiy tenglik va umumiy farovonlikni himoya qilish uchun oʻta katta shaxsiy boylikka cheklov qoʻyishga axloqan haqli',
    'Shaxsiy boylikni cheklash mulk huquqini buzgani va jasur tadbirkorlik ragʻbatini soʻndirgani uchun axloqan asossiz',
    '["boylik chegarasi","siyosiy tenglik","kapital chiqib ketishi","mulk huquqi","tadbirkorlik tavakkalchiligi"]'::jsonb
  ),
  (
    'wealth-cap-extreme-inequality',
    'uz-Cyrl',
    'Ҳаддан ташқари катта шахсий бойликка демократик чеклов қўйиш ахлоқан асослими?',
    'Бойликнинг ўта тор доирада тўпланиши оз сонли инсонларга оммавий ахборот воситалари, хайрия, сиёсат ва капитал тақсимотида улкан таъсир беради. Чеклов тарафдорлари маълум чегарадан ортиқ бойлик ҳаётий эҳтиёжга хизмат қилмаслигини ва сиёсий тенгликка таҳдид солишини айтса, танқидчилар бу мулк эркинлигини бузиб, узоқ муддатли инновацияни сусайтиришини таъкидлайди.',
    'Демократик жамиятлар сиёсий тенглик ва умумий фаровонликни ҳимоя қилиш учун ўта катта шахсий бойликка чеклов қўйишга ахлоқан ҳақли',
    'Шахсий бойликни чеклаш мулк ҳуқуқини бузгани ва жасур тадбиркорлик рағбатини сўндиргани учун ахлоқан асоссиз',
    '["бойлик чегараси","сиёсий тенглик","капитал чиқиб кетиши","мулк ҳуқуқи","тадбиркорлик таваккалчилиги"]'::jsonb
  ),
  (
    'public-shaming-online-accountability',
    'uz-Latn',
    'Internetdagi ommaviy sazoyi qilish ijtimoiy hisobdorlikka foydadan koʻra koʻproq zarar keltiradimi?',
    'Ijtimoiy tarmoqlar oddiy fuqarolarga rasmiy idoralar eʼtiborsiz qoldirgan qonunbuzarlik yoki adolatsizlikni fosh etish imkonini beradi. Shu bilan birga, virusli gʻazab toʻlqinlari koʻpincha xolis tekshiruvsiz harakatlanadi, nomutanosib umrbod zarar yetkazadi va baʼzan begunoh insonlarni nishonga oladi.',
    'Onlayn sazoyi qilish mutanosib adolat oʻrniga nazoratsiz olomon jazosini qoʻygani uchun foydadan koʻra koʻproq zarar keltiradi',
    'Rasmiy idoralar suisteʼmolni toʻxtata olmaganda onlayn jamoatchilik bosimi muhim hisobdorlik vositasi boʻlib qoladi',
    '["mutanosiblik","xolis tekshiruv","kuchlar tengsizligi","qoʻrquv muhiti","virusli kuchayish"]'::jsonb
  ),
  (
    'public-shaming-online-accountability',
    'uz-Cyrl',
    'Интернетдаги оммавий сазойи қилиш ижтимоий ҳисобдорликка фойдадан кўра кўпроқ зарар келтирадими?',
    'Ижтимоий тармоқлар оддий фуқароларга расмий идоралар эътиборсиз қолдирган қонунбузарлик ёки адолатсизликни фош этиш имконини беради. Шу билан бирга, вирусли ғазаб тўлқинлари кўпинча холис текширувсиз ҳаракатланади, номутаносиб умрбод зарар етказади ва баъзан бегуноҳ инсонларни нишонга олади.',
    'Онлайн сазойи қилиш мутаносиб адолат ўрнига назоратсиз оломон жазосини қўйгани учун фойдадан кўра кўпроқ зарар келтиради',
    'Расмий идоралар суистеъмолни тўхтата олмаганда онлайн жамоатчилик босими муҳим ҳисобдорлик воситаси бўлиб қолади',
    '["мутаносиблик","холис текширув","кучлар тенгсизлиги","қўрқув муҳити","вирусли кучайиш"]'::jsonb
  ),
  (
    'pay-transparency-job-postings',
    'uz-Latn',
    'Ish beruvchilarga barcha vakansiyalarda maosh oraligʻini ochiq koʻrsatish majburiy boʻlishi kerakmi?',
    'Anʼanaviy tarzda maosh faqat suhbatlarning oxirgi bosqichida aytilib, ish beruvchiga ustunlik berar va haq toʻlashdagi nomutanosiblikni yashirardi. Maosh shaffofligi qonunlari real maosh oraligʻini eʼlonda koʻrsatishni talab qilib, tenglik foydasi hamda ishga olishdagi moslashuvchanlik oʻrtasida bahs uygʻotmoqda.',
    'Ish beruvchilar har bir ish eʼlonida real maosh oraligʻini koʻrsatishga qonunan majbur boʻlishi kerak',
    'Ish beruvchilar noyob nomzodlarga mos taklif bera olishi uchun maoshni eʼlon qilish ixtiyoriy qolishi kerak',
    '["axborot tengsizligi","adolatli maosh","maoshlar siqilishi","yollash samaradorligi","sunʼiy keng oraliq"]'::jsonb
  ),
  (
    'pay-transparency-job-postings',
    'uz-Cyrl',
    'Иш берувчиларга барча вакансияларда маош оралиғини очиқ кўрсатиш мажбурий бўлиши керакми?',
    'Анъанавий тарзда маош фақат суҳбатларнинг охирги босқичида айтилиб, иш берувчига устунлик берар ва ҳақ тўлашдаги номутаносибликни яширарди. Маош шаффофлиги қонунлари реал маош оралиғини эълонда кўрсатишни талаб қилиб, тенглик фойдаси ҳамда ишга олишдаги мослашувчанлик ўртасида баҳс уйғотмоқда.',
    'Иш берувчилар ҳар бир иш эълонида реал маош оралиғини кўрсатишга қонунан мажбур бўлиши керак',
    'Иш берувчилар ноёб номзодларга мос таклиф бера олиши учун маошни эълон қилиш ихтиёрий қолиши керак',
    '["ахборот тенгсизлиги","адолатли маош","маошлар сиқилиши","ёллаш самарадорлиги","сунъий кенг оралиқ"]'::jsonb
  ),
  (
    'non-compete-clauses-employment',
    'uz-Latn',
    'Mehnat shartnomalaridagi raqobatchiga oʻtishni taqiqlovchi bandlar koʻpchilik sohalarda bekor qilinishi kerakmi?',
    'Raqobatni cheklovchi bandlar xodim ishdan ketganidan keyin maʼlum muddat raqib kompaniyaga oʻtishini yoki oʻz startapini ochishini taqiqlaydi. Dastlab tijorat sirlariga ega yuqori rahbarlar uchun yaratilgan bu shart endi oʻrta boʻgʻin va xizmat sohalariga ham yoyilib, xodim erkinligi hamda biznes sarmoyasini himoya qilish oʻrtasida bahs keltirib chiqarmoqda.',
    'Xodimlar erkin ish almashtirishi va yangi biznes boshlashi uchun raqobatchiga oʻtishni taqiqlovchi bandlar keng miqyosda taqiqlanishi kerak',
    'Tijorat sirlari va kadrlar tayyorlashga kiritilgan sarmoyani himoya qilish uchun tor chegaralangan bunday bandlar saqlanib qolishi kerak',
    '["mehnat harakatchanligi","tijorat sirlari","innovatsiya almashinuvi","muzokara kuchi","maxfiylik kelishuvi"]'::jsonb
  ),
  (
    'non-compete-clauses-employment',
    'uz-Cyrl',
    'Меҳнат шартномаларидаги рақобатчига ўтишни тақиқловчи бандлар кўпчилик соҳаларда бекор қилиниши керакми?',
    'Рақобатни чекловчи бандлар ходим ишдан кетганидан кейин маълум муддат рақиб компанияга ўтишини ёки ўз стартапини очишини тақиқлайди. Дастлаб тижорат сирларига эга юқори раҳбарлар учун яратилган бу шарт энди ўрта бўғин ва хизмат соҳаларига ҳам ёйилиб, ходим эркинлиги ҳамда бизнес сармоясини ҳимоя қилиш ўртасида баҳс келтириб чиқармоқда.',
    'Ходимлар эркин иш алмаштириши ва янги бизнес бошлаши учун рақобатчига ўтишни тақиқловчи бандлар кенг миқёсда тақиқланиши керак',
    'Тижорат сирлари ва кадрлар тайёрлашга киритилган сармояни ҳимоя қилиш учун тор чегараланган бундай бандлар сақланиб қолиши керак',
    '["меҳнат ҳаракатчанлиги","тижорат сирлари","инновация алмашинуви","музокара кучи","махфийлик келишуви"]'::jsonb
  ),
  (
    'universal-basic-income-ai-automation',
    'uz-Latn',
    'Hukumatlar SI sababli ish oʻrinlari qisqarishini yumshatish uchun umumiy bazaviy daromad joriy etishi kerakmi?',
    'Generativ SI va robototexnikaning tezkor rivoji mehnat bozori qisqargan ish oʻrinlari oʻrnini yetarlicha yaxshi maoshli kasblar bilan toʻldira oladimi, degan bahsni kuchaytirdi. Umumiy bazaviy daromad (UBI) har bir voyaga yetgan fuqaroga shartsiz pul toʻlovini nazarda tutib, manzilli yordam va qayta oʻqitish dasturlariga muqobil sifatida koʻriladi.',
    'Hukumatlar SI keltirib chiqaradigan oʻzgarishlar sharoitida iqtisodiy barqarorlik uchun umumiy bazaviy daromadni bosqichma-bosqich joriy etishi kerak',
    'Hukumatlar qimmat umumiy pul toʻlovi oʻrniga manzilli ijtimoiy himoya va qayta kasbga oʻqitishga sarmoya kiritishi kerak',
    '["avtomatlashtirish taʼsiri","byudjet barqarorligi","manzilli va umumiy yordam","inflyatsiya xavfi","mehnat qadri"]'::jsonb
  ),
  (
    'universal-basic-income-ai-automation',
    'uz-Cyrl',
    'Ҳукуматлар СИ сабабли иш ўринлари қисқаришини юмшатиш учун умумий базавий даромад жорий этиши керакми?',
    'Генератив СИ ва робототехниканинг тезкор ривожи меҳнат бозори қисқарган иш ўринлари ўрнини етарлича яхши маошли касблар билан тўлдира оладими, деган баҳсни кучайтирди. Умумий базавий даромад (UBI) ҳар бир вояга етган фуқарога шартсиз пул тўловини назарда тутиб, манзилли ёрдам ва қайта ўқитиш дастурларига муқобил сифатида кўрилади.',
    'Ҳукуматлар СИ келтириб чиқарадиган ўзгаришлар шароитида иқтисодий барқарорлик учун умумий базавий даромадни босқичма-босқич жорий этиши керак',
    'Ҳукуматлар қиммат умумий пул тўлови ўрнига манзилли ижтимоий ҳимоя ва қайта касбга ўқитишга сармоя киритиши керак',
    '["автоматлаштириш таъсири","бюджет барқарорлиги","манзилли ва умумий ёрдам","инфляция хавфи","меҳнат қадри"]'::jsonb
  ),
  (
    'right-to-disconnect-after-hours',
    'uz-Latn',
    'Xodimlar ish vaqtidan keyin ish yozishmalaridan uzilish boʻyicha qonuniy huquqqa ega boʻlishi kerakmi?',
    'Smartfonlar va messenjerlar ish vaqti bilan shaxsiy hayot oʻrtasidagi chegarani xiralashtirib, koʻplab kasblarda doimiy aloqada boʻlish kutilmasini yaratdi. Bir qator davlatlar xodimlarga shartnomadan tashqari soatlarda ish xabarlariga javob bermaslik huquqini qonun bilan mustahkamladi.',
    'Xodimlar ish soatlaridan tashqari xabarlarga hech qanday bosimsiz javob bermaslik boʻyicha qonuniy huquqqa ega boʻlishi kerak',
    'Aloqa tartibi moslashuvchan va xalqaro jamoalarga xalaqit beradigan qatʼiy qonunlar bilan emas, balki jamoa kelishuvi bilan belgilanishi kerak',
    '["doimiy aloqa madaniyati","kasbiy charchoq","moslashuvchan jadval","xalqaro jamoalar","boshqaruv odatlari"]'::jsonb
  ),
  (
    'right-to-disconnect-after-hours',
    'uz-Cyrl',
    'Ходимлар иш вақтидан кейин иш ёзишмаларидан узилиш бўйича қонуний ҳуқуққа эга бўлиши керакми?',
    'Смартфонлар ва мессенжерлар иш вақти билан шахсий ҳаёт ўртасидаги чегарани хиралаштириб, кўплаб касбларда доимий алоқада бўлиш кутилмасини яратди. Бир қатор давлатлар ходимларга шартномадан ташқари соатларда иш хабарларига жавоб бермаслик ҳуқуқини қонун билан мустаҳкамлади.',
    'Ходимлар иш соатларидан ташқари хабарларга ҳеч қандай босимсиз жавоб бермаслик бўйича қонуний ҳуқуққа эга бўлиши керак',
    'Алоқа тартиби мослашувчан ва халқаро жамоаларга халақит берадиган қатъий қонунлар билан эмас, балки жамоа келишуви билан белгиланиши керак',
    '["доимий алоқа маданияти","касбий чарчоқ","мослашувчан жадвал","халқаро жамоалар","бошқарув одатлари"]'::jsonb
  ),
  (
    'performance-bonuses-vs-flat-team-pay',
    'uz-Latn',
    'Shaxsiy mukofot pullari ish sifatini umumiy jamoaviy toʻlovdan koʻra yaxshiroq oshiradimi?',
    'Tashkilotlar koʻpincha kuchli xodimlarni ragʻbatlantirish uchun maosh oshishi va mukofotlarni shaxsiy reytinglarga bogʻlaydi. Tanqidchilar esa bu usul faqat yakka oʻlchanadigan ishlarda samara berishini, murakkab jamoaviy mehnatda esa hamkorlikka putur yetkazib, koʻrsatkichlar ortidan quvishga olib kelishini aytadi.',
    'Shaxsiy natija mukofotlari yuqori sifatga undaydi va faol xodimlarni boqimandalardan adolatli ajratadi',
    'Umumiy jamoaviy mukofotlash chuqurroq hamkorlikni kuchaytiradi va shaxsiy koʻrsatkichlarni sunʼiy oshirishning oldini oladi',
    '["Gudxart qonuni","boqimandalik muammosi","psixologik xavfsizlik","aqliy mehnat","hissani baholash xatosi"]'::jsonb
  ),
  (
    'performance-bonuses-vs-flat-team-pay',
    'uz-Cyrl',
    'Шахсий мукофот пуллари иш сифатини умумий жамоавий тўловдан кўра яхшироқ оширадими?',
    'Ташкилотлар кўпинча кучли ходимларни рағбатлантириш учун маош ошиши ва мукофотларни шахсий рейтингларга боғлайди. Танқидчилар эса бу усул фақат якка ўлчанадиган ишларда самара беришини, мураккаб жамоавий меҳнатда эса ҳамкорликка путур етказиб, кўрсаткичлар ортидан қувишга олиб келишини айтади.',
    'Шахсий натижа мукофотлари юқори сифатга ундайди ва фаол ходимларни боқимандалардан адолатли ажратади',
    'Умумий жамоавий мукофотлаш чуқурроқ ҳамкорликни кучайтиради ва шахсий кўрсаткичларни сунъий оширишнинг олдини олади',
    '["Гудхарт қонуни","боқимандалик муаммоси","психологик хавфсизлик","ақлий меҳнат","ҳиссани баҳолаш хатоси"]'::jsonb
  ),
  (
    'congestion-pricing-urban-traffic',
    'uz-Latn',
    'Yirik shaharlar jamoat transportini moliyalashtirish uchun markazga kirishni pullik qilishi kerakmi?',
    'Tirbandliklar yirik shaharlarda ulkan vaqt yoʻqotilishi, havo ifloslanishi va tez yordam kechikishiga sabab boʻlmoqda. Tirbandlik toʻlovi tigʻiz soatlarda markazga kiruvchi haydovchilardan haq olib, mablagʻni avtobus, metro va xavfsiz koʻchalarga yoʻnaltiradi; biroq transporti sust chekka hududlardan qatnovchilar buni adolatsiz moliyaviy yuk deb biladi.',
    'Yirik shaharlar tirbandlikni kamaytirish, havoni tozalash va jamoat transportini rivojlantirish uchun pullik kirish tizimini joriy etishi kerak',
    'Tirbandlik toʻlovi qulay transport muqobiliga ega boʻlmagan ishchi qatnovchilarga adolatsiz yuk tushirib, mahalliy savdoga zarar yetkazadi',
    '["tashqi zararlar","regressiv toʻlov","transport adolati","maqsadli tushum","transport tanlovi"]'::jsonb
  ),
  (
    'congestion-pricing-urban-traffic',
    'uz-Cyrl',
    'Йирик шаҳарлар жамоат транспортини молиялаштириш учун марказга киришни пуллик қилиши керакми?',
    'Тирбандликлар йирик шаҳарларда улкан вақт йўқотилиши, ҳаво ифлосланиши ва тез ёрдам кечикишига сабаб бўлмоқда. Тирбандлик тўлови тиғиз соатларда марказга кирувчи ҳайдовчилардан ҳақ олиб, маблағни автобус, метро ва хавфсиз кўчаларга йўналтиради; бироқ транспорти суст чекка ҳудудлардан қатновчилар буни адолатсиз молиявий юк деб билади.',
    'Йирик шаҳарлар тирбандликни камайтириш, ҳавони тозалаш ва жамоат транспортини ривожлантириш учун пуллик кириш тизимини жорий этиши керак',
    'Тирбандлик тўлови қулай транспорт муқобилига эга бўлмаган ишчи қатновчиларга адолатсиз юк тушириб, маҳаллий савдога зарар етказади',
    '["ташқи зарарлар","регрессив тўлов","транспорт адолати","мақсадли тушум","транспорт танлови"]'::jsonb
  ),
  (
    'compulsory-voting-democracies',
    'uz-Latn',
    'Demokratik davlatlarda milliy saylovlarda ovoz berish majburiy boʻlishi kerakmi?',
    'Ixtiyoriy saylov tizimlarida ishtirok koʻpincha 65% dan past boʻlib, vakillik koʻproq yoshi katta, badavlat va faol guruhlar foydasiga ogʻadi. Avstraliya va Belgiya kabi davlatlar fuqarolardan saylovda qatnashishni qonunan talab qiladi, bu esa fuqarolik burchi va qatnashmaslik erkinligi oʻrtasida bahs uygʻotadi.',
    'Demokratik davlatlar teng vakillikni taʼminlash uchun boʻsh byulleten tanlovi bilan majburiy ovoz berishni joriy etishi kerak',
    'Qatnashmaslik huquqi siyosiy ifodaning muhim qismi boʻlgani sababli ovoz berish ixtiyoriy qolishi kerak',
    '["fuqarolik burchi","ishtirok nomutanosibligi","ifoda erkinligi","tasodifiy ovoz","siyosiy qutblashuv"]'::jsonb
  ),
  (
    'compulsory-voting-democracies',
    'uz-Cyrl',
    'Демократик давлатларда миллий сайловларда овоз бериш мажбурий бўлиши керакми?',
    'Ихтиёрий сайлов тизимларида иштирок кўпинча 65% дан паст бўлиб, вакиллик кўпроқ ёши катта, бадавлат ва фаол гуруҳлар фойдасига оғади. Австралия ва Белгия каби давлатлар фуқаролардан сайловда қатнашишни қонунан талаб қилади, бу эса фуқаролик бурчи ва қатнашмаслик эркинлиги ўртасида баҳс уйғотади.',
    'Демократик давлатлар тенг вакилликни таъминлаш учун бўш бюллетен танлови билан мажбурий овоз беришни жорий этиши керак',
    'Қатнашмаслик ҳуқуқи сиёсий ифоданинг муҳим қисми бўлгани сабабли овоз бериш ихтиёрий қолиши керак',
    '["фуқаролик бурчи","иштирок номутаносиблиги","ифода эркинлиги","тасодифий овоз","сиёсий қутблашув"]'::jsonb
  ),
  (
    'cashless-society-public-policy',
    'uz-Latn',
    'Savdo va xizmat koʻrsatish nuqtalari naqd pul qabul qilishni davom ettirishga qonunan majbur boʻlishi kerakmi?',
    'Karta va mobil hamyonlar toʻlovni tezlashtiradi, naqd pul oʻgʻirligini kamaytiradi va hisob-kitobni osonlashtiradi. Biroq tobora koʻproq kafe va xizmatlar naqdsiz tizimga oʻtgani sayin bank hisobiga ega boʻlmagan aholi, maxfiylik, tarmoq uzilishlari va keksalarning imkoniyatlari haqida xavotirlar ortmoqda.',
    'Moliyaviy qamrov, maxfiylik va tizimli barqarorlik uchun bizneslar naqd pul qabul qilishga qonunan majbur boʻlishi kerak',
    'Raqamli toʻlovlar rivojlangani sayin xarajatlarni va xavfsizlik xatarlarini kamaytirish uchun bizneslar naqdsiz ishlashda erkin boʻlishi kerak',
    '["moliyaviy qamrov","toʻlov maxfiyligi","tizimli barqarorlik","kichik biznes xarajati","bankdan tashqari aholi"]'::jsonb
  ),
  (
    'cashless-society-public-policy',
    'uz-Cyrl',
    'Савдо ва хизмат кўрсатиш нуқталари нақд пул қабул қилишни давом эттиришга қонунан мажбур бўлиши керакми?',
    'Карта ва мобил ҳамёнлар тўловни тезлаштиради, нақд пул ўғирлигини камайтиради ва ҳисоб-китобни осонлаштиради. Бироқ тобора кўпроқ кафе ва хизматлар нақдсиз тизимга ўтгани сайин банк ҳисобига эга бўлмаган аҳоли, махфийлик, тармоқ узилишлари ва кексаларнинг имкониятлари ҳақида хавотирлар ортмоқда.',
    'Молиявий қамров, махфийлик ва тизимли барқарорлик учун бизнеслар нақд пул қабул қилишга қонунан мажбур бўлиши керак',
    'Рақамли тўловлар ривожлангани сайин харажатларни ва хавфсизлик хатарларини камайтириш учун бизнеслар нақдсиз ишлашда эркин бўлиши керак',
    '["молиявий қамров","тўлов махфийлиги","тизимли барқарорлик","кичик бизнес харажати","банкдан ташқари аҳоли"]'::jsonb
  ),
  (
    'short-term-rentals-housing-limits',
    'uz-Latn',
    'Shaharlar uy-joy narxini saqlab qolish uchun qisqa muddatli sayyohlik ijarasini qatʼiy cheklashi kerakmi?',
    'Uy-joy almashish platformalari mulkdorlarga qoʻshimcha daromad, sayyohlarga esa qulay turar joy beradi. Biroq talab yuqori shaharlarda sarmoyadorlarning qisqa muddatli ijaralari uzoq muddatli kvartiralar sonini qisqartirib, ijara narxini oshirishi va turar joy mahallalarini vaqtinchalik mehmonxona hududiga aylantirishi mumkin.',
    'Shaharlar uzoq muddatli uy-joy taklifi va mahalla barqarorligini asrash uchun tijorat qisqa muddatli ijarasini qatʼiy cheklashi kerak',
    'Shaharlar mulkdorlarning qisqa muddatli ijara huquqini cheklash oʻrniga yangi uy-joy qurilishini kengaytirishi kerak',
    '["uy-joy taklifi","sarmoyaviy ijara","mulk huquqi","turizm iqtisodiyoti","qurilish cheklovlari"]'::jsonb
  ),
  (
    'short-term-rentals-housing-limits',
    'uz-Cyrl',
    'Шаҳарлар уй-жой нархини сақлаб қолиш учун қисқа муддатли сайёҳлик ижарасини қатъий чеклаши керакми?',
    'Уй-жой алмашиш платформалари мулкдорларга қўшимча даромад, сайёҳларга эса қулай турар жой беради. Бироқ талаб юқори шаҳарларда сармоядорларнинг қисқа муддатли ижаралари узоқ муддатли квартиралар сонини қисқартириб, ижара нархини ошириши ва турар жой маҳаллаларини вақтинчалик меҳмонхона ҳудудига айлантириши мумкин.',
    'Шаҳарлар узоқ муддатли уй-жой таклифи ва маҳалла барқарорлигини асраш учун тижорат қисқа муддатли ижарасини қатъий чеклаши керак',
    'Шаҳарлар мулкдорларнинг қисқа муддатли ижара ҳуқуқини чеклаш ўрнига янги уй-жой қурилишини кенгайтириши керак',
    '["уй-жой таклифи","сармоявий ижара","мулк ҳуқуқи","туризм иқтисодиёти","қурилиш чекловлари"]'::jsonb
  ),
  (
    'national-civic-service-year',
    'uz-Latn',
    'Yoshlar uchun bir yillik haq toʻlanadigan majburiy fuqarolik yoki jamoat xizmati joriy etilishi kerakmi?',
    'Ijtimoiy qutblashuv, fuqarolik ishonchining pasayishi hamda keksalarga qarash, taʼlim va ekologiya sohalaridagi kadrlar yetishmovchiligi fonida 18–21 yoshlilar uchun umumiy haq toʻlanadigan xizmat yili taklif etilmoqda. Tanqidchilar majburiy mehnat shaxsiy erkinlikni buzishini, taʼlim va karyerani kechiktirishini hamda katta byudjet talab qilishini aytadi.',
    'Davlatlar ijtimoiy birdamlik va jamoat salohiyatini mustahkamlash uchun bir yillik haq toʻlanadigan umumiy fuqarolik xizmatini joriy etishi kerak',
    'Majburiy mehnat shaxsiy erkinlikni cheklagani va kasbiy yoʻlni izdan chiqargani uchun milliy xizmat qatʼiy ixtiyoriy qolishi kerak',
    '["ijtimoiy kapital","majburiy mehnat","muqobil xarajat","qatlamlararo birdamlik","tashkiliy xarajat"]'::jsonb
  ),
  (
    'national-civic-service-year',
    'uz-Cyrl',
    'Ёшлар учун бир йиллик ҳақ тўланадиган мажбурий фуқаролик ёки жамоат хизмати жорий этилиши керакми?',
    'Ижтимоий қутблашув, фуқаролик ишончининг пасайиши ҳамда кексаларга қараш, таълим ва экология соҳаларидаги кадрлар етишмовчилиги фонида 18–21 ёшлилар учун умумий ҳақ тўланадиган хизмат йили таклиф этилмоқда. Танқидчилар мажбурий меҳнат шахсий эркинликни бузишини, таълим ва карьерани кечиктиришини ҳамда катта бюджет талаб қилишини айтади.',
    'Давлатлар ижтимоий бирдамлик ва жамоат салоҳиятини мустаҳкамлаш учун бир йиллик ҳақ тўланадиган умумий фуқаролик хизматини жорий этиши керак',
    'Мажбурий меҳнат шахсий эркинликни чеклагани ва касбий йўлни издан чиқаргани учун миллий хизмат қатъий ихтиёрий қолиши керак',
    '["ижтимоий капитал","мажбурий меҳнат","муқобил харажат","қатламлараро бирдамлик","ташкилий харажат"]'::jsonb
  ),
  (
    'moral-responsibility-without-free-will',
    'uz-Latn',
    'Inson tanlovlari avvalgi sabablar bilan shakllansa, jamiyat axloqiy ayblov va maqtovni oqlay oladimi?',
    'Neyrofan, genetika va psixologiya insonning moyilliklari, oʻzini tutishi va tafakkuri oʻzi tanlamagan biologiya va tarbiya bilan chuqur bogʻliqligini koʻrsatmoqda. Qatʼiy deterministlar bu jazolovchi ayblovni inkor etadi desa, kompatibilistlar axloqiy masʼuliyat sababiyatdan qochishga emas, balki insonning oʻz qadriyatlari va mulohazasiga koʻra harakat qilishiga bogʻliqligini taʼkidlaydi.',
    'Sababsiz tasodif emas, balki insonning oʻz qadriyatlari asosida ixtiyoriy harakat qilishi muhim boʻlgani uchun axloqiy masʼuliyat oʻrinli boʻlib qoladi',
    'Agar har bir tanlov inson tanlamagan sabablarga borib taqalsa, haqiqiy axloqiy ayblov va qasoskor jazo mantiqan oqlanmaydi',
    '["kompatibilizm","qatʼiy determinizm","jazolovchi adolat","axloqiy munosabat","qayta tarbiyalash"]'::jsonb
  ),
  (
    'moral-responsibility-without-free-will',
    'uz-Cyrl',
    'Инсон танловлари аввалги сабаблар билан шаклланса, жамият ахлоқий айблов ва мақтовни оқлай оладими?',
    'Нейрофан, генетика ва психология инсоннинг мойилликлари, ўзини тутиши ва тафаккури ўзи танламаган биология ва тарбия билан чуқур боғлиқлигини кўрсатмоқда. Қатъий детерминистлар бу жазоловчи айбловни инкор этади деса, компатибилистлар ахлоқий масъулият сабабиятдан қочишга эмас, балки инсоннинг ўз қадриятлари ва мулоҳазасига кўра ҳаракат қилишига боғлиқлигини таъкидлайди.',
    'Сабабсиз тасодиф эмас, балки инсоннинг ўз қадриятлари асосида ихтиёрий ҳаракат қилиши муҳим бўлгани учун ахлоқий масъулият ўринли бўлиб қолади',
    'Агар ҳар бир танлов инсон танламаган сабабларга бориб тақалса, ҳақиқий ахлоқий айблов ва қасоскор жазо мантиқан оқланмайди',
    '["компатибилизм","қатъий детерминизм","жазоловчи адолат","ахлоқий муносабат","қайта тарбиялаш"]'::jsonb
  ),
  (
    'happiness-vs-meaningful-struggle',
    'uz-Latn',
    'Yaxshi hayot baxtni koʻpaytirishdan koʻra mazmunli kurash bilan belgilanadimi?',
    'Faylasuflar va psixologlar huzur-halovatga asoslangan farovonlikni (gedonik baxt) maqsad, oʻsish va ezgu burchga bagʻishlanishga asoslangan maʼnodan ajratadi. Ota-onalik, ijodiy kamolot va ijtimoiy islohot kabi qadrli yoʻllar qisqa muddatli qulaylikni kamaytirsa-da, hayot mazmunini chuqurlashtiradi.',
    'Haqiqiy yaxshi hayot qulaylik hisobiga boʻlsa ham mazmunli va talabchan maqsadlar sari intilish bilan belgilanadi',
    'Barqaror baxt va behuda azobdan xoli xotirjamlik yaxshi hayotning haqiqiy poydevoridir',
    '["huzur va maʼno","tajriba mashinasi","azobni ulugʻlash","hayot maqsadi","farovonlik"]'::jsonb
  ),
  (
    'happiness-vs-meaningful-struggle',
    'uz-Cyrl',
    'Яхши ҳаёт бахтни кўпайтиришдан кўра мазмунли кураш билан белгиланадими?',
    'Файласуфлар ва психологлар ҳузур-ҳаловатга асосланган фаровонликни (гедоник бахт) мақсад, ўсиш ва эзгу бурчга бағишланишга асосланган маънодан ажратади. Ота-оналик, ижодий камолот ва ижтимоий ислоҳот каби қадрли йўллар қисқа муддатли қулайликни камайтирса-да, ҳаёт мазмунини чуқурлаштиради.',
    'Ҳақиқий яхши ҳаёт қулайлик ҳисобига бўлса ҳам мазмунли ва талабчан мақсадлар сари интилиш билан белгиланади',
    'Барқарор бахт ва беҳуда азобдан холи хотиржамлик яхши ҳаётнинг ҳақиқий пойдеворидир',
    '["ҳузур ва маъно","тажриба машинаси","азобни улуғлаш","ҳаёт мақсади","фаровонлик"]'::jsonb
  ),
  (
    'moral-progress-inevitable-or-fragile',
    'uz-Latn',
    'Insoniyat tarixi shunchaki texnologik oʻzgarish emas, balki haqiqiy axloqiy taraqqiyotni koʻrsatadimi?',
    'Soʻnggi asrlarda qullik rasman taqiqlandi, ayollar va ozchiliklarning huquqlari kengaydi, oʻta qashshoqlik kamaydi. Tanqidchilar esa aynan shu davr sanoatlashgan urushlar, qirgʻinlar, ekologik inqiroz va yangi kuzatuv shakllarini keltirib chiqarganini aytib, inson tabiati oʻzgarmaganini, faqat vositalar kuchayganini taʼkidlaydi.',
    'Huquqlar doirasi va qonuniy hisobdorlik kengayishi insoniyat tarixida haqiqiy axloqiy taraqqiyot borligini koʻrsatadi',
    'Koʻrinadigan axloqiy oʻsish asosan texnologik va iqtisodiy qulaylik boʻlib, oʻzgarmagan qabilaviy ong va yangi zararlarni yashiradi',
    '["kengayayotgan axloq doirasi","sanoatlashgan zarar","axloqiy chekinish","huquqiy meʼyorlar","ekologik axloq"]'::jsonb
  ),
  (
    'moral-progress-inevitable-or-fragile',
    'uz-Cyrl',
    'Инсоният тарихи шунчаки технологик ўзгариш эмас, балки ҳақиқий ахлоқий тараққиётни кўрсатадими?',
    'Сўнгги асрларда қуллик расман тақиқланди, аёллар ва озчиликларнинг ҳуқуқлари кенгайди, ўта қашшоқлик камайди. Танқидчилар эса айнан шу давр саноатлашган урушлар, қирғинлар, экологик инқироз ва янги кузатув шаклларини келтириб чиқарганини айтиб, инсон табиати ўзгармаганини, фақат воситалар кучайганини таъкидлайди.',
    'Ҳуқуқлар доираси ва қонуний ҳисобдорлик кенгайиши инсоният тарихида ҳақиқий ахлоқий тараққиёт борлигини кўрсатади',
    'Кўринадиган ахлоқий ўсиш асосан технологик ва иқтисодий қулайлик бўлиб, ўзгармаган қабилавий онг ва янги зарарларни яширади',
    '["кенгаяётган ахлоқ доираси","саноатлашган зарар","ахлоқий чекиниш","ҳуқуқий меъёрлар","экологик ахлоқ"]'::jsonb
  ),
  (
    'privacy-intrinsic-right-or-instrumental',
    'uz-Latn',
    'Qonunbuzarlik qilmaydigan inson uchun ham shaxsiy maxfiylik oʻz-oʻzidan qadrlimi?',
    'Kuzatuv kameralari, tahlil tizimlari va raqamli profillash odatiy holga aylangan sari «yashiradigan narsasi yoʻq odam qoʻrqmaydi» degan fikr tez-tez yangraydi. Maxfiylik tadqiqotchilari esa maxfiylik aybni berkitish emas, balki erkin fikrlash, yaqinlik, tajriba va fuqarolik mustaqilligi uchun zarur ijtimoiy chegara ekanini taʼkidlaydi.',
    'Shaxsiy maxfiylik qonunga toʻliq boʻysunuvchi insonlar uchun ham erkin fikr, yaqinlik va mustaqillikning ajralmas shartidir',
    'Maxfiylik asosan amaliy vosita boʻlib, kuzatuv aniq xavfsizlik yoki qulaylik keltirganda uni oqilona cheklash mumkin',
    '["kuzatuv taʼsiri","axborot tengsizligi","kontekst buzilishi","oʻz-oʻzini cheklash","xavfsizlik murosalari"]'::jsonb
  ),
  (
    'privacy-intrinsic-right-or-instrumental',
    'uz-Cyrl',
    'Қонунбузарлик қилмайдиган инсон учун ҳам шахсий махфийлик ўз-ўзидан қадрлими?',
    'Кузатув камералари, таҳлил тизимлари ва рақамли профиллаш одатий ҳолга айланган сари «яширадиган нарсаси йўқ одам қўрқмайди» деган фикр тез-тез янграйди. Махфийлик тадқиқотчилари эса махфийлик айбни беркитиш эмас, балки эркин фикрлаш, яқинлик, тажриба ва фуқаролик мустақиллиги учун зарур ижтимоий чегара эканини таъкидлайди.',
    'Шахсий махфийлик қонунга тўлиқ бўйсунувчи инсонлар учун ҳам эркин фикр, яқинлик ва мустақилликнинг ажралмас шартидир',
    'Махфийлик асосан амалий восита бўлиб, кузатув аниқ хавфсизлик ёки қулайлик келтирганда уни оқилона чеклаш мумкин',
    '["кузатув таъсири","ахборот тенгсизлиги","контекст бузилиши","ўз-ўзини чеклаш","хавфсизлик муросалари"]'::jsonb
  ),
  (
    'digital-immortality-mind-uploading',
    'uz-Latn',
    'Inson ongini raqamli muhitga aniq koʻchirib oʻtkazilsa, u hali ham oʻsha inson boʻlib qoladimi?',
    'Shaxsiyat falsafasi inson miyasidagi xotira, feʼl-atvor va tafakkurni dasturiy tizimga aniq koʻchirish asl insonning hayotini davom ettiradimi-yoʻqmi degan masalani oʻrganadi. Bu jumboq ruhiy uzluksizlik nazariyalarini biologik tanaga bogʻliqlik qarashlari bilan toʻqnashtiradi — ayniqsa asl tana va raqamli nusxa bir vaqtda mavjud boʻlsa.',
    'Xotira, ruhiy uzluksizlik va irodani saqlagan aniq raqamli koʻchirma haqiqatan ham oʻsha insonning oʻzi boʻladi',
    'Raqamli koʻchirma asl inson emas, alohida nusxa boʻladi, chunki shaxsiyat uzluksiz biologik tana tajribasi bilan chambarchas bogʻliq',
    '["ruhiy uzluksizlik","nusxalanish paradoksi","biologik tana","aynanlik va oʻxshashlik","tashuvchi mustaqilligi"]'::jsonb
  ),
  (
    'digital-immortality-mind-uploading',
    'uz-Cyrl',
    'Инсон онгини рақамли муҳитга аниқ кўчириб ўтказилса, у ҳали ҳам ўша инсон бўлиб қоладими?',
    'Шахсият фалсафаси инсон миясидаги хотира, феъл-атвор ва тафаккурни дастурий тизимга аниқ кўчириш асл инсоннинг ҳаётини давом эттирадими-йўқми деган масалани ўрганади. Бу жумбоқ руҳий узлуксизлик назарияларини биологик танага боғлиқлик қарашлари билан тўқнаштиради — айниқса асл тана ва рақамли нусха бир вақтда мавжуд бўлса.',
    'Хотира, руҳий узлуксизлик ва иродани сақлаган аниқ рақамли кўчирма ҳақиқатан ҳам ўша инсоннинг ўзи бўлади',
    'Рақамли кўчирма асл инсон эмас, алоҳида нусха бўлади, чунки шахсият узлуксиз биологик тана тажрибаси билан чамбарчас боғлиқ',
    '["руҳий узлуксизлик","нусхаланиш парадокси","биологик тана","айнанлик ва ўхшашлик","ташувчи мустақиллиги"]'::jsonb
  )
) as v(
  slug,
  locale,
  title,
  neutral_context,
  position_a_label,
  position_b_label,
  key_concepts_json
)
join public.topics t on t.slug = v.slug
on conflict (topic_id, locale) do nothing;

commit;
