// ---------- ingredients ----------
// measure: pour (hold, grams on scale), spoon (tsp increments), count (eggs)
const ING = {
  flour:        {name:'Flour',          color:'#f2ede1', measure:'pour', gpc:125,  rate:45, kind:'flour'},
  sugar:        {name:'Sugar',          color:'#fbfaf4', measure:'pour', gpc:200,  rate:55, kind:'sugar'},
  brown_sugar:  {name:'Brown Sugar',    color:'#a36b37', measure:'pour', gpc:213,  rate:40, kind:'sugar'},
  butter:       {name:'Butter',         color:'#f3db84', measure:'pour', gpc:227,  rate:28, kind:'fat'},
  oil:          {name:'Oil',            color:'#e8c94f', measure:'pour', gpc:218,  rate:30, kind:'fat', liquid:true},
  egg:          {name:'Eggs',           color:'#f0b234', measure:'count', each:50, kind:'egg'},
  milk:         {name:'Milk',           color:'#fbfbf5', measure:'pour', gpc:240,  rate:38, kind:'liquid', liquid:true},
  water:        {name:'Water',          color:'#d9e9f1', measure:'pour', gpc:236,  rate:42, kind:'liquid', liquid:true},
  molasses:     {name:'Molasses',       color:'#2b1408', measure:'pour', gpc:328,  rate:13, kind:'syrup', liquid:true},
  cocoa:        {name:'Cocoa',          color:'#4a2a1a', measure:'pour', gpc:85,  rate:22, kind:'cocoa'},
  chips:        {name:'Choc Chips',     color:'#3a2113', measure:'pour', gpc:170,  rate:34, kind:'addin'},
  vanilla:      {name:'Vanilla',        color:'#4a2a14', measure:'spoon', gpt:4.2, kind:'flavor', liquid:true},
  baking_soda:  {name:'Baking Soda',    color:'#ffffff', measure:'spoon', gpt:5.5, kind:'soda'},
  baking_powder:{name:'Baking Powder',  color:'#fafafa', measure:'spoon', gpt:4.0, kind:'powder'},
  salt:         {name:'Salt',           color:'#ffffff', measure:'spoon', gpt:6.0, kind:'salt'},
  yeast:        {name:'Yeast',          color:'#c9a46a', measure:'spoon', gpt:3.1, kind:'yeast'},
  cinnamon:     {name:'Cinnamon',       color:'#8a4d24', measure:'spoon', gpt:2.6, kind:'spice'},
  banana:       {name:'Bananas',        color:'#e6d08e', measure:'count', each:118, kind:'fruit'},
  ginger:       {name:'Ginger',         color:'#c49a4f', measure:'spoon', gpt:1.8, kind:'spice'},
};
const ING_ORDER = ['flour','sugar','brown_sugar','cocoa','butter','egg','milk','oil','water','molasses','chips',
  'vanilla','baking_soda','baking_powder','salt','yeast','cinnamon','ginger','banana'];

const SPOONS = [
  {id:'1/8', label:'⅛ tsp', tsp:0.125},
  {id:'1/4', label:'¼ tsp', tsp:0.25},
  {id:'1/2', label:'½ tsp', tsp:0.5},
  {id:'1',   label:'1 tsp', tsp:1},
  {id:'T',   label:'1 tbsp', tsp:3},
];

// ---------- recipes ----------
// show: how the amount is written on the card (default "<g> g")
const RECIPES = [
  {
    id:'ccc', name:'Chocolate Chip Cookies', method:'scoop', diff:1,
    ing:{butter:113, sugar:100, brown_sugar:107, egg:50, vanilla:4.2, flour:156, baking_soda:2.75, salt:3, chips:170},
    show:{egg:'1 egg', vanilla:'1 tsp', baking_soda:'½ tsp', salt:'½ tsp', butter:'113 g, softened'},
    butter:'soft', cream:true,
    oven:375, minutes:11, refSize:50, target:192, brown:1.0, gluten:60,
    steps:['Cream soft butter + both sugars until fluffy','Beat in egg + vanilla','Mix in flour, soda + salt','Fold in chips',
      'Scoop 3 tbsp balls, 2 in apart','Bake 375°F, 10–12 min, until edges are golden'],
  },
  {
    id:'ginger', name:'Gingerbread People', method:'cutout', diff:2,
    ing:{butter:113, brown_sugar:160, molasses:164, egg:50, vanilla:4.2, flour:375, baking_soda:5.5, salt:3, ginger:5.4, cinnamon:5.2},
    show:{egg:'1 egg', vanilla:'1 tsp', baking_soda:'1 tsp', salt:'½ tsp', ginger:'1 tbsp', cinnamon:'2 tsp', butter:'113 g, softened'},
    butter:'soft', cream:true,
    oven:350, minutes:9, refThick:6, target:195, brown:0.8, gluten:70,
    steps:['Cream soft butter + brown sugar','Beat in molasses, egg + vanilla','Mix in flour, soda, salt + spices',
      'Chill the dough 1 hr','Flour the counter, roll ¼ in (6 mm) thick','Cut shapes','Bake 350°F, 8–10 min','Decorate'],
  },
  {
    id:'sugar', name:'Sugar Cookie Cutouts', method:'cutout', diff:2,
    ing:{butter:170, sugar:150, egg:50, vanilla:8.4, flour:281, baking_powder:4, salt:3},
    show:{egg:'1 egg', vanilla:'2 tsp', baking_powder:'1 tsp', salt:'½ tsp', butter:'170 g, softened'},
    butter:'soft', cream:true,
    oven:350, minutes:9, refThick:6, target:193, brown:0.5, gluten:70,
    steps:['Cream soft butter + sugar','Beat in egg + vanilla','Mix in flour, baking powder + salt',
      'Chill the dough 1 hr','Flour the counter, roll ¼ in (6 mm) thick','Cut shapes','Bake 350°F, 8–10 min, barely golden edges','Decorate'],
  },
  {
    id:'brownies', name:'Fudgy Brownies', method:'pan', pan:'square', diff:1,
    ing:{butter:113, sugar:200, egg:100, vanilla:4.2, cocoa:28, flour:63, salt:1.5, baking_powder:1},
    show:{egg:'2 eggs', vanilla:'1 tsp', salt:'¼ tsp', baking_powder:'¼ tsp', butter:'113 g, melted'},
    butter:'melted', cream:false,
    oven:350, minutes:25, target:185, brown:1.0, gluten:30, dark:true,
    steps:['Stir melted butter + sugar','Beat in eggs + vanilla','Stir in cocoa, flour, salt + baking powder — don’t overmix',
      'Grease or line an 8 in square pan','Spread batter in pan','Bake 350°F, 23–27 min'],
  },
  {
    id:'cake', name:'Vanilla Cake', method:'pan', pan:'round', diff:2,
    ing:{butter:113, sugar:200, egg:100, vanilla:8.4, flour:188, baking_powder:8, salt:3, milk:180},
    show:{egg:'2 eggs', vanilla:'2 tsp', baking_powder:'2 tsp', salt:'½ tsp', butter:'113 g, softened'},
    butter:'soft', cream:true,
    oven:350, minutes:30, target:205, brown:0.9, gluten:28,
    steps:['Cream soft butter + sugar until pale + fluffy','Beat in eggs one at a time, then vanilla',
      'Mix in flour, baking powder, salt + milk — just until smooth','Grease or line a 9 in round pan','Pour in batter, smooth top',
      'Bake 350°F, 28–32 min, until a toothpick comes out clean'],
  },
  {
    id:'pancakes', name:'Fluffy Pancakes', method:'griddle', diff:2,
    ing:{flour:188, sugar:25, baking_powder:8, salt:3, milk:300, egg:50, butter:43, vanilla:4.2},
    show:{egg:'1 egg', baking_powder:'2 tsp', salt:'½ tsp', vanilla:'1 tsp', butter:'43 g, melted'},
    butter:'melted', cream:false,
    panTemp:370, target:198, brown:1.0, gluten:14, lumpy:true,
    steps:['Whisk flour, sugar, baking powder + salt','Add milk, egg, melted butter + vanilla','Stir until JUST combined — lumps are fine',
      'Heat pan to medium, butter it','Pour ¼ cup per pancake','Flip when bubbles pop + edges look set','Cook 1–2 min more'],
  },
  {
    id:'bread', name:'Sandwich Bread', method:'loaf', diff:3,
    ing:{flour:406, water:266, yeast:7, salt:9, sugar:25, oil:27},
    show:{yeast:'2¼ tsp', salt:'1½ tsp', water:'266 g, warm'},
    butter:null, cream:false,
    oven:375, minutes:32, target:195, brown:1.1, gluten:999,
    steps:['Mix flour, yeast, sugar, salt, warm water + oil into a shaggy dough','Knead 8–10 min until smooth + stretchy',
      'Shape into a greased loaf pan','Proof until doubled, ~1 in above the rim','Bake 375°F, 30–35 min, to 190–200°F inside'],
  },
  {
    id:'dblchoc', name:'Double Chocolate Cookies', method:'scoop', diff:1,
    ing:{butter:113, sugar:100, brown_sugar:107, egg:50, vanilla:4.2, flour:125, cocoa:28, baking_soda:2.75, salt:1.5, chips:170},
    show:{egg:'1 egg', vanilla:'1 tsp', baking_soda:'½ tsp', salt:'¼ tsp', butter:'113 g, softened'},
    butter:'soft', cream:true, dark:true,
    oven:350, minutes:11, refSize:50, target:190, brown:1.0, gluten:60,
    steps:['Cream soft butter + both sugars','Beat in egg + vanilla','Mix in flour, cocoa, soda + salt','Fold in chips',
      'Scoop 3 tbsp balls, 2 in apart','Bake 350°F, 10–12 min — they firm up as they cool'],
  },
  {
    id:'shortbread', name:'Shortbread Cutouts', method:'cutout', diff:2,
    ing:{butter:227, sugar:100, vanilla:4.2, flour:250, salt:1.5},
    show:{vanilla:'1 tsp', salt:'¼ tsp', butter:'227 g, softened'},
    butter:'soft', cream:true,
    oven:325, minutes:16, refThick:6, target:195, brown:0.45, gluten:70,
    steps:['Cream soft butter + sugar','Mix in vanilla, then flour + salt — it’ll be crumbly, press it together',
      'Chill the dough 1 hr','Flour the counter, roll ¼ in (6 mm) thick','Cut shapes','Bake 325°F, 15–18 min — pale with just-golden edges','Decorate'],
  },
  {
    id:'blondies', name:'Blondies', method:'pan', pan:'square', diff:1,
    ing:{butter:113, brown_sugar:213, egg:50, vanilla:4.2, flour:125, baking_powder:1, salt:1.5, chips:85},
    show:{egg:'1 egg', vanilla:'1 tsp', baking_powder:'¼ tsp', salt:'¼ tsp', butter:'113 g, melted'},
    butter:'melted', cream:false,
    oven:350, minutes:24, target:185, brown:1.1, gluten:30,
    steps:['Stir melted butter + brown sugar','Beat in egg + vanilla','Stir in flour, baking powder + salt, then chips — don’t overmix',
      'Grease or line an 8 in square pan','Spread batter in pan','Bake 350°F, 22–26 min, golden on top'],
  },
  {
    id:'chococake', name:'Chocolate Cake', method:'pan', pan:'round', diff:2,
    ing:{sugar:200, flour:110, cocoa:28, baking_powder:3, baking_soda:4.1, salt:3, egg:50, milk:120, oil:55, vanilla:4.2, water:118},
    show:{egg:'1 egg', baking_powder:'¾ tsp', baking_soda:'¾ tsp', salt:'½ tsp', vanilla:'1 tsp', water:'118 g, boiling'},
    butter:null, cream:false, dark:true,
    oven:350, minutes:32, target:205, brown:0.9, gluten:28,
    steps:['Whisk sugar, flour, cocoa, baking powder, soda + salt','Add egg, milk, oil + vanilla, mix 1 min',
      'Stir in boiling water — the batter gets really thin, that’s right','Grease or line a 9 in round pan','Pour in batter',
      'Bake 350°F, 30–35 min, until a toothpick comes out clean'],
  },
  {
    id:'banana', name:'Banana Bread', method:'pan', pan:'loaf', diff:2,
    ing:{banana:354, butter:76, baking_soda:5.5, salt:0.75, sugar:150, egg:50, vanilla:4.2, flour:188},
    show:{banana:'3 ripe, mashed', egg:'1 egg', baking_soda:'1 tsp', salt:'⅛ tsp', vanilla:'1 tsp', butter:'76 g, melted'},
    butter:'melted', cream:false,
    oven:350, minutes:60, target:200, brown:1.25, gluten:25,
    steps:['Mash the bananas in the bowl','Stir in melted butter','Mix in soda + salt, then sugar, egg + vanilla','Stir in flour — just until no dry streaks',
      'Grease a loaf pan','Pour in batter','Bake 350°F, 55–65 min, until a toothpick comes out clean'],
  },
];

// structural groups used for judging ratios (relative to flour)
function groupsOf(g){
  const v = id => g[id]||0;
  return {
    flour: v('flour') + v('cocoa')*0.6,
    fat:   v('butter') + v('oil'),
    sugar: v('sugar') + v('brown_sugar') + v('molasses')*0.75,
    egg:   v('egg'),
    liquid:v('milk') + v('water') + v('molasses')*0.25 + v('banana')*0.6,
    leaven:v('baking_soda')*4 + v('baking_powder'),
    salt:  v('salt'),
    yeast: v('yeast'),
    cocoa: v('cocoa'),
    spice: v('ginger')+v('cinnamon'),
    chips: v('chips'),
    vanilla: v('vanilla'),
    banana: v('banana'),
  };
}

const GROUP_TOL = {fat:.13, sugar:.16, egg:.25, liquid:.12, leaven:.35, salt:.45, yeast:.35, cocoa:.25, spice:.5, chips:.5, vanilla:.8, banana:.3};

// short notes for ratio problems  [too much, too little, missing]
const GROUP_NOTES = {
  flour: ['Too much flour — dry + crumbly','Not enough flour — it spread everywhere'],
  fat:   ['Way too much butter — greasy','Not enough fat — dry + tough','No fat at all — basically a cracker'],
  sugar: ['Too much sugar — sticky-sweet','Not sweet enough','No sugar — sad + pale'],
  egg:   ['Too much egg — rubbery + eggy','Not enough egg — falls apart','No egg — crumbly mess'],
  liquid:['Too much liquid — soggy','Too dry — needed more liquid','No liquid — didn’t come together'],
  leaven:['Too much leavening — bitter + collapsed','Not enough leavening — dense','No leavening — flat as a pancake (rip)'],
  salt:  ['Too salty — ocean vibes','Needed more salt','No salt — tastes flat'],
  yeast: ['Too much yeast — boozy + yeasty','Not enough yeast — slow, dense','No yeast — it’s a brick'],
  cocoa: ['So much cocoa — bitter','Not chocolatey enough','Forgot the cocoa?!'],
  spice: ['Spice overload — mouth on fire','Needed more spice','Where are the spices?'],
  chips: ['Chip overload (honestly valid)','Kinda stingy with the chips','Chocolate chip cookies… with no chips'],
  vanilla:['Very vanilla-y','A little plain','Forgot the vanilla — a little plain'],
  banana:['Banana overload — gummy','Not banana-y enough','Banana bread… with no bananas'],
};

const METHOD_LABEL = {scoop:'Scooped Cookies', cutout:'Cutout Cookies', pan:'Pan Bake', griddle:'Pancakes', loaf:'Bread Loaf'};

const VERDICTS = [
  [4.75,'bakery-level. frame it.'],
  [4.0,'actually so good'],
  [3.0,'solid. would eat again'],
  [2.0,'edible… mostly'],
  [1.0,'the smoke alarm had opinions'],
  [0,'a crime scene'],
];

const ICING = ['#ffffff','#e8679a','#7a1f2e','#d6303a','#2e8b57','#2b1d22','#7fc4f0','#f6d24a','#b07ae0'];

// US measuring cups / butter measures (cups)
const US_CUPS = [{label:'1 tbsp', c:1/16}, {label:'¼ cup', c:.25}, {label:'⅓ cup', c:1/3}, {label:'½ cup', c:.5}, {label:'1 cup', c:1}];
const US_BUTTER = [{label:'1 tbsp', c:1/16}, {label:'½ stick', c:.25}, {label:'1 stick', c:.5}];
