/**
 * The questions the assistant's search is measured on (ROADMAP item 85). Invented student material, never anyone's real notes.
 * Each half has its own notes' families and questions: `tune` is what the rules were chosen on, `held` is only for the final number.
 * Families are notes that look alike and differ in a name, a code or a number, as weekly notes do: that is where search by meaning is weak.
 */
export type Half = "tune" | "held";
export type Kind = "exact" | "meaning" | "nothing";
export type SetNote = { key: string; title: string; content: string };
export type SetQuestion = { half: Half; kind: Kind; ask: string; expect: string | null };

const rows = (text: string) => text.trim().split("\n").map((line) => line.split("|").map((cell) => cell.trim()));

const labs = rows(`
3|titration of acetic acid|Defne Arslan|0.42 M
4|enzyme kinetics|Kerem Polat|0.18 mM
5|gel electrophoresis|Lina Haddad|1.2 kb
6|spectrophotometry|Omar Khalil|0.73 absorbance
7|bacterial staining|Selin Aydin|64 colonies
8|osmosis in potato cells|Tariq Mansour|0.31 M
9|chromatography of pigments|Yara Nasser|0.88 Rf
10|yeast fermentation|Emir Kaya|22 ml of gas
11|buffer capacity|Hana Saleh|pH 7.4
12|DNA extraction|Can Demir|140 ng`).map(([n, topic, partner, result]) => ({
  key: `lab-${n}`,
  title: `Lab report ${n}`,
  content: `Laboratory session ${n} was about ${topic}. I worked with ${partner} and we followed the handout step by step.\n\nOur measured result was ${result}. The write-up needs an introduction, a method, the results table and a short discussion of the errors.`,
}));

const errors = rows(`
E1047|the camera node lost its frame buffer|raising the shared memory limit to 2 GB
E1074|the motor driver did not answer|reseating the CAN cable
E1147|the map server started before the clock|adding a five second delay to the launch file
E1407|the battery monitor reported a negative voltage|recalibrating the ADC
E2041|the planner could not find a path|lowering the obstacle inflation radius
E2014|the lidar dropped packets|moving it to the USB 3 port
E2410|the arm hit its joint limit|homing the arm before each run
E3107|the logger filled the disk|rotating the bags every ten minutes`).map(([code, cause, fix]) => ({
  key: `err-${code}`,
  title: `Robot debugging log`,
  content: `The robot stopped during the run and the console printed ${code}. After some searching I found that ${cause}.\n\nIt was fixed by ${fix}. Write this down because it will happen again before the demo.`,
}));

const meetings = rows(`
Aylin Toprak|the literature review is too long and must be cut to eight pages
Burak Ozdemir|the baseline should be a logistic regression
Ceren Yildiz|the consent form has to mention audio recording
Deniz Acar|the figures need a colour-blind safe palette
Ege Sahin|the server budget ends in March
Farah Idris|the interview questions must be translated
Gokhan Er|the abstract is due before the conference registration
Hale Kurt|the ethics board meets only once a month`).map(([who, point], i) => ({
  key: `meet-${who.split(" ")[0].toLowerCase()}`,
  title: `Supervision meeting ${i + 1}`,
  content: `Met with ${who} to talk about the progress of the project. We went over the plan for the next two weeks and what is blocking us.\n\nMain point: ${point}. Next meeting in two weeks, same place.`,
}));

const papers = rows(`
Vaswani|2017|attention replaces recurrence in sequence models|BLEU 28.4
Kingma|2014|an optimiser with adaptive moment estimates|learning rate 0.001
He|2016|residual connections let very deep networks train|152 layers
Srivastava|2014|randomly dropping units reduces overfitting|dropout 0.5
Ioffe|2015|normalising layer inputs speeds up training|batch size 32
Ronneberger|2015|an encoder and decoder with skip connections segments cells|572 pixels
Goodfellow|2014|two networks compete to generate samples|minimax loss
Hochreiter|1997|gated memory cells keep gradients alive over long sequences|1000 steps`).map(([who, year, idea, detail]) => ({
  key: `paper-${who.toLowerCase()}`,
  title: `Reading notes`,
  content: `Paper by ${who} and colleagues, ${year}. The main idea is that ${idea}.\n\nThe number to remember is ${detail}. I should compare this with the other papers in the reading list and add it to the related work section.`,
}));

const rooms = rows(`
CMP4102|Computer vision|B214|Monday at 10:00
CMP4201|Natural language processing|B241|Tuesday at 13:00
MATH2011|Probability|D105|Wednesday at 09:00
MATH2101|Linear algebra|D150|Thursday at 11:00
PHY1120|Mechanics|C318|Friday at 14:00
PHY1210|Electromagnetism|C381|Monday at 15:00
HIST1005|Republic history|A012|Tuesday at 17:00
ENG1050|Academic writing|A021|Wednesday at 12:00`).map(([code, name, room, when]) => ({
  key: `room-${code}`,
  title: `${name} first week`,
  content: `First week of ${code}. The lecture is in room ${room} on ${when}. Bring a laptop and the printed outline.\n\nAttendance counts for ten percent, late work loses points every day, and office hours are by appointment.`,
}));

const parts = rows(`
TPS54331|a step-down converter|the 5 V rail on the sensor board
TPS63020|a buck-boost converter|the battery supply
DRV8825|a stepper driver|the camera slider
DRV8833|a dual motor driver|the small rover
MPU6050|an accelerometer and gyroscope|the balance controller
BME280|a humidity and pressure sensor|the weather station
INA219|a current sensor|the power logger
SX1276|a long range radio|the field node`).map(([part, what, where]) => ({
  key: `part-${part}`,
  title: `Component notes`,
  content: `${part} is ${what}. I used it for ${where} and it worked after checking the datasheet twice.\n\nSolder the decoupling capacitor close to the pins and keep the ground path short. Order two spare ones next time.`,
}));

const single: SetNote[] = [
  { key: "sleep", title: "Why I am tired", content: "I stay up until two in the morning before deadlines and then cannot focus the next day. Going to bed at eleven for a week made the mornings much easier." },
  { key: "rent", title: "Flat costs", content: "The landlord wants the money on the first of each month. Electricity and water are split between the three of us, and the internet contract ends in June." },
  { key: "bread", title: "Sourdough", content: "Feed the starter the evening before. Mix flour, water and salt, fold the dough four times, and let it rest overnight in the fridge before baking it in a hot pot." },
  { key: "memory", title: "How to remember things", content: "Testing yourself a few days apart works better than reading the chapter again. Each time recall is a little hard, the memory gets stronger." },
  { key: "visa", title: "Residence permit", content: "The appointment needs the student certificate, four photos, the insurance policy and proof of address. Apply at least sixty days before the old one runs out." },
  { key: "gym", title: "Training plan", content: "Three sessions a week: legs on the first, pushing on the second, pulling on the third. Add a little weight only when all the repetitions are clean." },
  { key: "intern", title: "Applying for summer work", content: "Companies open their positions for students in October. The first message should say in two lines what I built and link to the repository." },
  { key: "overfit", title: "When a model learns the training set", content: "The training error keeps falling while the validation error climbs. Stop early, gather more examples, or make the network smaller." },
];

export const NOTES: SetNote[] = [...labs, ...errors, ...meetings, ...papers, ...rooms, ...parts, ...single];

const q = (half: Half, kind: Kind, text: string): SetQuestion[] =>
  rows(text).map(([ask, expect]) => ({ half, kind, ask, expect: expect ?? null }));

export const QUESTIONS: SetQuestion[] = [
  ...q("tune", "exact", `
What did I get in lab 7?|lab-7
Which lab did I do with Hana Saleh?|lab-11
What was lab report 10 about?|lab-10
Who was my partner in lab 4?|lab-4
How did I fix E1047?|err-E1047
What does error E1074 mean?|err-E1074
What caused E2014?|err-E2014
How do I solve E3107?|err-E3107
What did Ceren Yildiz say?|meet-ceren
What was the main point from Gokhan?|meet-gokhan
What should I change after meeting Burak Ozdemir?|meet-burak
What did Farah want me to do?|meet-farah`),
  ...q("tune", "meaning", `
Why do I feel exhausted in the mornings?|sleep
When do I have to pay for the apartment?|rent
What is the best way to study so it sticks?|memory
My network does great on training data and badly on new data, what now?|overfit
Which experiment used potatoes?|lab-8
Which robot problem was about running out of storage?|err-E3107
Who told me the form must talk about recording sound?|meet-ceren
How do I make the loaf?|bread`),
  ...q("tune", "nothing", `
What is the melting point of tungsten?
Who won the 1998 World Cup?
How do I change the oil in a car?
What is the capital of Mongolia?
How do I fix E9999?
What did Zeynep Bulut say?
What time does the ferry to Bursa leave?
What was the result of lab 27?`),
  ...q("held", "exact", `
What is the idea in the Hochreiter paper?|paper-hochreiter
What number should I remember from Ioffe?|paper-ioffe
What did Kingma propose?|paper-kingma
What are my notes on Ronneberger 2015?|paper-ronneberger
Where is CMP4201 taught?|room-CMP4201
When is MATH2101?|room-MATH2101
Which course is in room C381?|room-PHY1210
What is in A021?|room-ENG1050
What did I use the DRV8833 for?|part-DRV8833
What is a TPS63020?|part-TPS63020
Where did I use INA219?|part-INA219
What does the SX1276 do?|part-SX1276`),
  ...q("held", "meaning", `
What papers do I need for staying in the country?|visa
How should I plan my workouts?|gym
How do I get a placement for next summer?|intern
Which paper is about two models playing against each other?|paper-goodfellow
Which chip measures how damp the air is?|part-BME280
Which paper lets networks get very deep?|paper-he
What do I use to tell which way is up on the balancing robot?|part-MPU6050
Which class covers magnets and charge?|room-PHY1210`),
  ...q("held", "nothing", `
What is the boiling point of mercury?
Who painted the Night Watch?
How do I tie a bow tie?
What is the population of Peru?
What is an LM7805?
Where is BIO3300 taught?
What does the paper by Schmidhuber say?
Which song won the contest last year?`),
];
