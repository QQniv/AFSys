(function(){
  const { useState, useEffect, useMemo, useRef } = React;
  const fmtInt = (n)=> new Intl.NumberFormat('ru-RU').format(Math.round(n||0));
  const fmt2 = (n)=> (Number.isFinite(n) ? n.toFixed(2) : '0.00');
  const fmtRub = (n)=> new Intl.NumberFormat('ru-RU',{style:'currency',currency:'RUB',maximumFractionDigits:0}).format(Math.round(n||0));
  const clamp = (v,min,max)=> Math.min(max, Math.max(min, isFinite(v)?v:0));
  const readParams = ()=> Object.fromEntries(new URLSearchParams(location.search).entries());
  const pushParams = (obj)=> { const sp = new URLSearchParams(obj); history.replaceState(null,'','?'+sp.toString()); };

  // ====== Профили технологии: NF vs RO ======
  const TECH_PROFILES = {
    NF: {
      kwhPerM3: 0.4, reagentsRurPerM3: 0.4,
      nfMembranePrice: 20000, nfMembraneFrac: 1/3,
      recovery: 0.85 // доля выхода (для справки/сравнения)
    },
    RO: {
      kwhPerM3: 0.8, reagentsRurPerM3: 0.6,
      nfMembranePrice: 25000, nfMembraneFrac: 0.5,
      recovery: 0.7
    }
  };

  const DEFAULTS = {
    theme:'light', tech:'NF',
    apts:500, pplPerApt:3, lpdPerPerson:180,
    occupancy:0.95, kh:2.2, ks:1.15, nfModuleM3h:1, nPlus1:true,
    suppliers:[
      {id:'ecvols',name:'Ecvols',url:'https://ecvols.ru'},
      {id:'clinvo',name:'Clinvo',url:'https://clinvo.ru'},
      {id:'gfshop',name:'GF-Shop',url:'https://gf-shop.ru'},
      {id:'inox',name:'InoxPoint',url:'https://inoxpoint.ru'},
      {id:'stout',name:'Stout',url:'https://stout.ru'},
      {id:'other',name:'Другой',url:''},
    ],
    items:[
      {key:'nf',label:'НФ/RO‑установка',unitCap:(s)=>s.nfModuleM3h,price:185450,supplier:'ecvols'},
      {key:'uf',label:'UF‑блок',unitCap:()=>10,price:557977,supplier:'clinvo'},
      {key:'uv',label:'УФ‑установка',unitCap:()=>10,price:76800,supplier:'other'},
      {key:'pump',label:'Насос',unitCap:()=>10,price:283929,supplier:'gfshop'},
      {key:'carbon',label:'Колонна с углём',unitCap:()=>2,price:117720,supplier:'other'},
      {key:'mineral',label:'Минерализатор',unitCap:()=>0,price:80000,supplier:'other'},
      {key:'tank',label:'Емкость 5 м³',unitCap:()=>0,price:120000,supplier:'other'},
      {key:'inox',label:'Трубопровод нерж (м)',unitCap:()=>0,price:1105,supplier:'inox'},
      {key:'pex',label:'Трубопровод PEX‑a (м)',unitCap:()=>0,price:399,supplier:'stout'},
      {key:'plc',label:'ПЛК + датчики',unitCap:()=>0,price:250000,supplier:'other'},
      {key:'install',label:'Монтаж/ПНР',unitCap:()=>0,price:850000,supplier:'other'},
      {key:'room',label:'Работы по помещению, ₽/м²',unitCap:()=>0,price:8000,supplier:'other'},
      {key:'design',label:'Проект + согласования',unitCap:()=>0,price:400000,supplier:'other'},
    ],
    fixed:{tanks:2, inoxM_base:400, pexM_base:1600},
    roomModel:{baseArea:12, perNF:3.5, serviceCorridor:10, extraPer10m3h:4},
    pipesModel:{inoxPerM2:1.5, pexPerM2:3.0},
    laborModel:{baseHours:120, perUnitHours:6, perM2Hours:0.8, hourlyRate:1200},
    opx:{loadFactor:0.35, inflationScenario:'baseline', tariffRurPerKwh:7.0,
         uvLampHours:9000, uvLampPrice:12000, uvLampsPerUnit:1, serviceY1:150000, unplannedPctY1:0.03},
    inflationCurves:{baseline:[4.0,4.2,4.0,3.8,3.8], optimistic:[3.5,3.7,3.5,3.3,3.3], conservative:[5.0,5.0,4.8,4.5,4.3]}
  };

  const useSticky = (key, init)=>{
    const [v, setV] = React.useState(()=>{
      const p = Object.fromEntries(new URLSearchParams(location.search).entries());
      if (p[key] !== undefined){ try { return JSON.parse(p[key]); } catch { return p[key]; } }
      try { const raw = localStorage.getItem('v21:'+key); return raw ? JSON.parse(raw) : init; } catch { return init; }
    });
    useEffect(()=>{ try{ localStorage.setItem('v21:'+key, JSON.stringify(v)); }catch{} }, [key,v]);
    return [v,setV];
  };

  function ThemeToggle({theme,setTheme}){
    useEffect(()=>{ document.documentElement.setAttribute('data-theme', theme); },[theme]);
    return React.createElement('div',{className:'switch'},
      React.createElement('span',null,'Тема'),
      React.createElement('button',{onClick:()=> setTheme(theme==='light'?'dark':'light')}, theme==='light'?'Светлая':'Тёмная')
    );
  }
  function NumberInput({label,value,onChange,step=1,min=0,max=1e9}){
    return React.createElement('label',{className:'row'},
      React.createElement('span',null,label),
      React.createElement('input',{className:'input',type:'number',step,value:Number.isFinite(value)?value:0,onChange:e=> onChange(clamp(parseFloat(e.target.value||'0'),min,max))})
    );
  }
  function Select({label,value,onChange,options}){
    return React.createElement('label',{className:'row'},
      React.createElement('span',null,label),
      React.createElement('select',{className:'input',value,onChange:e=> onChange(e.target.value)}, options.map(o=> React.createElement('option',{key:o.value,value:o.value},o.label)))
    );
  }

  function Suppliers({suppliers,setSuppliers,items,setItems, onCsvImport}){
    return React.createElement('div',{className:'card section'},
      React.createElement('div',{className:'h2'},'Поставщики и цены'),
      React.createElement('small',{className:'hint'},'Редактируйте список и цены. Можно импортировать CSV (позиция,цена,поставщик).'),
      React.createElement('div',{className:'actions',style:{margin:'8px 0'}},
        React.createElement('button',{onClick:()=> setSuppliers([...suppliers,{id:'sup'+Date.now(),name:'Новый',url:''}])},'Добавить поставщика'),
        React.createElement('button',{onClick:()=>{const a=document.createElement('a');a.href='sample_prices.csv';a.download='sample_prices.csv';a.click();}},'Скачать пример CSV'),
        React.createElement('button',{onClick:()=>{const inp=document.createElement('input');inp.type='file';inp.accept='.csv,text/csv';inp.onchange=async()=>{const txt=await inp.files[0].text(); onCsvImport(txt);}; inp.click();}},'Импорт CSV')
      ),
      React.createElement('div',{className:'kv'},
        React.createElement('div',null,
          React.createElement('div',{className:'h2'},'Список поставщиков'),
          React.createElement('table',null,
            React.createElement('thead',null,React.createElement('tr',null,React.createElement('th',null,'Название'),React.createElement('th',null,'URL'))),
            React.createElement('tbody',null,
              suppliers.map((s,idx)=> React.createElement('tr',{key:s.id},
                React.createElement('td',null,React.createElement('input',{className:'input',type:'text',value:s.name,onChange:e=>{const a=[...suppliers];a[idx]={...a[idx],name:e.target.value};setSuppliers(a);}})),
                React.createElement('td',null,React.createElement('input',{className:'input',type:'text',value:s.url,onChange:e=>{const a=[...suppliers];a[idx]={...a[idx],url:e.target.value};setSuppliers(a);}}))
              ))
            )
          )
        ),
        React.createElement('div',null,
          React.createElement('div',{className:'h2'},'Позиции и цены'),
          React.createElement('table',null,
            React.createElement('thead',null,React.createElement('tr',null,React.createElement('th',null,'Позиция'),React.createElement('th',null,'Цена, ₽'),React.createElement('th',null,'Поставщик'))),
            React.createElement('tbody',null,
              items.map((it,idx)=> React.createElement('tr',{key:it.key},
                React.createElement('td',null,it.label),
                React.createElement('td',null,React.createElement('input',{className:'input',type:'number',value:it.price,onChange:e=>{const a=[...items];a[idx]={...a[idx],price:parseFloat(e.target.value||'0')};setItems(a);}})),
                React.createElement('td',null,
                  React.createElement('select',{className:'input',value:it.supplier,onChange:e=>{const a=[...items];a[idx]={...a[idx],supplier:e.target.value};setItems(a);}},
                    suppliers.map(s=> React.createElement('option',{key:s.id,value:s.id},s.name))
                  )
                )
              ))
            )
          )
        )
      )
    );
  }

  function Charts({capexParts, opexYears}){
    const capexRef = useRef(null);
    const opexRef = useRef(null);
    const capexChart = useRef(null);
    const opexChart = useRef(null);
    useEffect(()=>{
      const ctx1 = capexRef.current.getContext('2d');
      const ctx2 = opexRef.current.getContext('2d');
      if(capexChart.current){ capexChart.current.destroy(); }
      if(opexChart.current){ opexChart.current.destroy(); }
      capexChart.current = new Chart(ctx1, {
        type:'doughnut',
        data:{ labels: capexParts.labels, datasets:[{ data: capexParts.values }]},
        options:{ plugins:{legend:{display:true}}, cutout:'55%' }
      });
      opexChart.current = new Chart(ctx2, {
        type:'bar',
        data:{ labels:['Г1','Г2','Г3','Г4','Г5'], datasets:[{ data: opexYears }]} ,
        options:{ plugins:{legend:{display:false}}, scales:{y:{beginAtZero:true}} }
      });
      return ()=>{ capexChart.current && capexChart.current.destroy(); opexChart.current && opexChart.current.destroy(); };
    }, [JSON.stringify(capexParts), JSON.stringify(opexYears)]);
    return React.createElement('div',{className:'grid', style:{marginTop:12}},
      React.createElement('div',{className:'card'}, React.createElement('div',{className:'h2'},'Структура CAPEX'), React.createElement('canvas',{ref:capexRef})),
      React.createElement('div',{className:'card'}, React.createElement('div',{className:'h2'},'OPEX по годам'), React.createElement('canvas',{ref:opexRef}))
    );
  }

  function About(){
    return React.createElement('div',{className:'card'},
      React.createElement('div',{className:'h2'},'О проекте'),
      React.createElement('p',null,'Мобильный калькулятор для предварительной оценки систем водоочистки в жилых домах.'),
      React.createElement('p',null,'Версия 2.1: NF vs RO, тёмная тема, сценарии инфляции/из файла, база поставщиков, CSV‑импорт прайса, модель площади/труб/трудозатрат, графики CAPEX/OPEX.'),
      React.createElement('p',null,'Формулы и допущения можно править в интерфейсе. Данные сохраняются локально в браузере.'),
      React.createElement('p',null,'Контакты/бренд можно настроить под ваш проект.')
    );
  }

  function App(){
    const [tab, setTab] = useState('calc'); // calc | prices | about
    const [theme,setTheme]=useSticky('theme','light');
    const [tech,setTech]=useSticky('tech','NF');
    const profile = TECH_PROFILES[tech];

    const [apts,setApts]=useSticky('apts',DEFAULTS.apts);
    const [pplPerApt,setPplPerApt]=useSticky('pplPerApt',DEFAULTS.pplPerApt);
    const [lpdPerPerson,setLpdPerPerson]=useSticky('lpd',DEFAULTS.lpdPerPerson);
    const [occupancy,setOccupancy]=useSticky('occ',DEFAULTS.occupancy);
    const [kh,setKh]=useSticky('kh',DEFAULTS.kh);
    const [ks,setKs]=useSticky('ks',DEFAULTS.ks);
    const [nfModuleM3h,setNfModuleM3h]=useSticky('nfmod',DEFAULTS.nfModuleM3h);
    const [nPlus1,setNPlus1]=useSticky('nplus1',DEFAULTS.nPlus1);

    const [suppliers,setSuppliers]=useSticky('suppliers', DEFAULTS.suppliers);
    const [items,setItems]=useSticky('items', DEFAULTS.items);
    const [fixed,setFixed]=useSticky('fixed', DEFAULTS.fixed);
    const [roomModel,setRoomModel]=useSticky('roomModel', DEFAULTS.roomModel);
    const [pipesModel,setPipesModel]=useSticky('pipesModel', DEFAULTS.pipesModel);
    const [laborModel,setLaborModel]=useSticky('laborModel', DEFAULTS.laborModel);
    const [opx,setOpx]=useSticky('opx', DEFAULTS.opx);
    const [inflationCurves,setInflationCurves]=useSticky('inflationCurves', DEFAULTS.inflationCurves);
    const [inflationFromFile,setInflationFromFile]=useSticky('inflationFromFile', []);

    useEffect(()=>{
      fetch('inflation.json',{cache:'no-store'}).then(r=> r.ok?r.json():Promise.reject()).then(data=>{
        setInflationFromFile(data && Array.isArray(data.rates)? data.rates: []);
      }).catch(()=>{});
    },[]);

    // CSV import for prices: "позиция,цена,поставщик"
    const onCsvImport = (csv)=>{
      const lines = csv.trim().split(/\r?\n/);
      const parsed = lines.map(l=> l.split(',').map(s=> s.trim()));
      const byLabel = Object.fromEntries(items.map(i=> [i.label.toLowerCase(), i]));
      const updated = [...items];
      for(const [label, price, supplier] of parsed){
        const key = (label||'').toLowerCase();
        if(byLabel[key]){
          const idx = updated.findIndex(i=> i.label.toLowerCase()===key);
          updated[idx] = {...updated[idx], price: parseFloat(price||'0')||0, supplier: supplier||updated[idx].supplier};
        }
      }
      setItems(updated);
      alert('Прайс обновлён из CSV');
    };

    const calc = useMemo(()=>{
      const population = apts * pplPerApt * occupancy;
      const m3PerDay = population * lpdPerPerson / 1000;
      const m3PerHourAvg = m3PerDay / 24;
      const m3PerHourPeak = m3PerHourAvg * kh;
      const requiredM3h = m3PerHourPeak * ks;
      const lPerHour = requiredM3h * 1000;
      const ceil=(x)=>Math.ceil(x);

      const nfCount=ceil(requiredM3h / nfModuleM3h);
      const ufCount=ceil(requiredM3h / 10);
      const uvRaw=ceil(requiredM3h / 10);
      const pumpRaw=ceil(requiredM3h / 10);
      const uvCount=nPlus1?Math.max(2,uvRaw):uvRaw;
      const pumpCount=nPlus1?Math.max(2,pumpRaw):pumpRaw;
      const carbonCount=ceil(requiredM3h / 2);

      const area = roomModel.baseArea + roomModel.perNF*nfCount + roomModel.serviceCorridor + roomModel.extraPer10m3h*(requiredM3h/10);
      const inoxM = fixed.inoxM_base + pipesModel.inoxPerM2*area;
      const pexM  = fixed.pexM_base  + pipesModel.pexPerM2*area;

      const laborHours = laborModel.baseHours + laborModel.perUnitHours*(nfCount+ufCount+uvCount+pumpCount+carbonCount) + laborModel.perM2Hours*area;
      const laborCost = laborHours * laborModel.hourlyRate;

      const priceMap = Object.fromEntries(items.map(i=>[i.key,i.price]));
      const capexParts = {
        labels: ['Мембранные блоки','Предочистка UF','УФ','Насосы','Угольные колонны','Минерализация','Ёмкости','Нерж трубы','PEX','ПЛК','Монтаж/ПНР','Помещение','Проект','Работы (часы)'],
        values: [
          priceMap.nf*nfCount, priceMap.uf*ufCount, priceMap.uv*uvCount, priceMap.pump*pumpCount,
          priceMap.carbon*carbonCount, priceMap.mineral*1, priceMap.tank*fixed.tanks, priceMap.inox*inoxM,
          priceMap.pex*pexM, priceMap.plc*1, priceMap.install*1, priceMap.room*area, priceMap.design*1, laborCost
        ]
      };
      const capex = capexParts.values.reduce((a,b)=>a+b,0);

      // OPEX with tech profile
      const annualM3 = requiredM3h * 24 * 365 * opx.loadFactor;
      const energyKwh = profile.kwhPerM3 * annualM3;
      const energyCost = energyKwh * opx.tariffRurPerKwh;
      const reagents = profile.reagentsRurPerM3 * annualM3;
      const membranes = profile.nfMembranePrice * nfCount * profile.nfMembraneFrac;
      const uvHoursYear = 8760 * opx.loadFactor;
      const uvReplPerUnitPerYear = Math.max(0, uvHoursYear / opx.uvLampHours);
      const uvCost = uvCount * opx.uvLampsPerUnit * uvReplPerUnitPerYear * opx.uvLampPrice;
      const service = opx.serviceY1;
      const unplanned = capex * (opx.unplannedPctY1||0.03);

      let inflRates = (opx.inflationScenario==='fromFile' && inflationFromFile.length>=5) ? inflationFromFile.slice(0,5)
                   : (DEFAULTS.inflationCurves[opx.inflationScenario] || DEFAULTS.inflationCurves.baseline);
      const year1 = energyCost + reagents + membranes + uvCost + service + unplanned;
      const inflate = (base,n)=>{ let acc=base; for(let i=0;i<n;i++){ acc *= 1 + (inflRates[i]||inflRates[inflRates.length-1])/100; } return acc; };
      const years=[year1, inflate(year1,1), inflate(year1,2), inflate(year1,3), inflate(year1,4)];
      const opex5y=years.reduce((a,b)=>a+b,0);

      return {population, requiredM3h, lPerHour, nfCount, ufCount, uvCount, pumpCount, carbonCount,
        area, inoxM, pexM, laborHours, laborCost, capex, capexParts, years, opex5y, techProfile: profile };
    },[apts,pplPerApt,lpdPerPerson,occupancy,kh,ks,nfModuleM3h,nPlus1,items,fixed,roomModel,pipesModel,laborModel,opx,tech, inflationFromFile]);

    useEffect(()=>{
      pushParams({ apts,pplPerApt,lpd:lpdPerPerson,occ:occupancy,kh,ks,nfmod:nfModuleM3h,nplus1:nPlus1?1:0, theme, tech });
      document.documentElement.setAttribute('data-theme', theme);
    },[apts,pplPerApt,lpdPerPerson,occupancy,kh,ks,nfModuleM3h,nPlus1,theme,tech]);

    return React.createElement('div',{className:'container'},
      React.createElement('div',{className:'header'},
        React.createElement('div',{className:'brand'},
          React.createElement('img',{src:'logo.svg',className:'logo',alt:'logo'}),
          React.createElement('div',{className:'h1'},'Калькулятор водоочистки v2.1')
        ),
        React.createElement(ThemeToggle,{theme,setTheme})
      ),

      React.createElement('div',{className:'tabs'},
        ['calc','prices','about'].map(t=> React.createElement('div',{
          key:t, className:'tab'+(tab===t?' active':''), onClick:()=>setTab(t)
        }, t==='calc'?'Расчёт':t==='prices'?'Поставщики':'О проекте'))
      ),

      tab==='calc' && React.createElement(React.Fragment,null,
        React.createElement('section',{className:'card'},
          React.createElement('div',{className:'h2'},'Быстрый расчёт'),
          React.createElement(Select,{label:'Технология', value:tech, onChange:setTech, options:[{value:'NF',label:'Нанофильтрация (NF)'},{value:'RO',label:'Обратный осмос (RO)'}]}),
          React.createElement(NumberInput,{label:'Квартиры, шт', value:apts, onChange:setApts, step:1, min:1}),
          React.createElement(NumberInput,{label:'Людей на квартиру, чел', value:pplPerApt, onChange:setPplPerApt, step:0.1, min:0.1, max:10}),
          React.createElement(NumberInput,{label:'Потребление на человека, л/сут', value:lpdPerPerson, onChange:setLpdPerPerson, step:1, min:1, max:1000}),
          React.createElement('div',{className:'badge'}, 'Профиль технологии влияет на kWh/м³, реагенты, мембраны и recovery.')
        ),
        React.createElement('section',{className:'card', style:{marginTop:12}},
          React.createElement('div',{className:'h2'},'Результаты'),
          React.createElement('div',{className:'grid'},
            React.createElement('div',{className:'tile'},React.createElement('div',{className:'label'},'Мощность, м³/ч'),React.createElement('div',{className:'value'},fmt2(calc.requiredM3h))),
            React.createElement('div',{className:'tile'},React.createElement('div',{className:'label'},'Мощность, л/ч'),React.createElement('div',{className:'value'},fmtInt(calc.lPerHour))),
            React.createElement('div',{className:'tile'},React.createElement('div',{className:'label'},'Площадь, м²'),React.createElement('div',{className:'value'},fmt2(calc.area))),
            React.createElement('div',{className:'tile'},React.createElement('div',{className:'label'},'Нерж. трубы, м'),React.createElement('div',{className:'value'},fmtInt(calc.inoxM))),
            React.createElement('div',{className:'tile'},React.createElement('div',{className:'label'},'PEX‑a трубы, м'),React.createElement('div',{className:'value'},fmtInt(calc.pexM))),
            React.createElement('div',{className:'tile'},React.createElement('div',{className:'label'},'Часы работ'),React.createElement('div',{className:'value'},fmtInt(calc.laborHours))),
            React.createElement('div',{className:'tile span'},React.createElement('div',{className:'label'},'CAPEX, ₽'),React.createElement('div',{className:'value'},fmtRub(calc.capex)))
          )
        ),
        React.createElement(Charts,{capexParts:calc.capexParts, opexYears:calc.years}),
        React.createElement('section',{className:'card', style:{marginTop:12}},
          React.createElement('div',{className:'h2'},'OPEX (5 лет)'),
          React.createElement('table',null,
            React.createElement('thead',null,React.createElement('tr',null,
              React.createElement('th',null,'Год 1'),React.createElement('th',null,'Год 2'),React.createElement('th',null,'Год 3'),React.createElement('th',null,'Год 4'),React.createElement('th',null,'Год 5'),React.createElement('th',null,'Итого'))),
            React.createElement('tbody',null,React.createElement('tr',null,
              calc.years.map((y,i)=> React.createElement('td',{key:i},fmtRub(y))), React.createElement('td',null,fmtRub(calc.opex5y)))))
        )
      ),

      tab==='prices' && React.createElement(Suppliers,{
        suppliers,setSuppliers,items,setItems,
        onCsvImport: (txt)=> onCsvImport(txt)
      }),

      tab==='about' && React.createElement(About,null),

      React.createElement('div',{className:'footer'},'v2.1 • NF vs RO • графики • CSV‑импорт • тёмная тема • PWA')
    );
  }

  ReactDOM.createRoot(document.getElementById('app')).render(React.createElement(App));
})();