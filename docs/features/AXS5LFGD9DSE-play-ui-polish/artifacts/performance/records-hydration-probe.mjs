const { chromium } = await import(process.env.FOODLE_PLAYWRIGHT_MODULE || "playwright");
const browser = await chromium.launch({
  executablePath: process.env.FOODLE_CHROMIUM_PATH || undefined,
});
const dateFixture = process.env.FOODLE_QA_DATE || "2026-12-01";
const fixtureSizes = (process.env.FOODLE_QA_WIDTHS || "320,390,1280").split(",").map(Number);
const savedNickname = process.env.FOODLE_QA_NICKNAME || '테스트 셰프';
const qaOrigin=process.argv[2]??'http://127.0.0.1:3027';
try {
  for(const width of fixtureSizes){
    const context=await browser.newContext({viewport:{width,height:900},reducedMotion:'reduce'});
    const page=await context.newPage();
    if (process.env.FOODLE_QA_DATE) await page.clock.setFixedTime(new Date(dateFixture + "T04:00:00Z"));
    const sampleCount=Number(process.env.FOODLE_QA_COUNT ?? 1);
    await page.addInitScript(({ sampleCount, dateFixture, savedNickname })=>{
      const shifts=[];
      window.qaShifts=shifts;
      new PerformanceObserver(({getEntries})=>{
        for(const entry of getEntries()){
          if(entry.hadRecentInput)continue;
          shifts.push({value:Number(entry.value.toFixed(6)),sources:entry.sources.map(({node})=>node?.nodeName)});
        }
      }).observe({type:'layout-shift',buffered:true});
      for(let i=0;i<sampleCount;i++){
        const date=new Date(Date.parse(dateFixture + "T00:00:00Z")-i*86400000).toISOString().slice(0,10);
        localStorage.setItem('foodle:record:v1:qa-'+i,JSON.stringify({
          puzzleId:'qa-'+i,title:'테스트 요리',date,attempts:2,success:true,stars:2,
        }));
      }
      if (sampleCount > 0) {
        localStorage.setItem('foodle:leaderboard-nickname:v1',savedNickname);
      }
    },{ sampleCount, dateFixture, savedNickname });
    let open;
    const gate=new Promise(resolve=>open=resolve);
    await page.route(/\/_next\/static\/.*\.js(?:\?|$)/,async route=>{await gate;await route.continue()});
    await page.goto(qaOrigin+'/records',{waitUntil:'commit'});
    await page.getByRole('heading',{name:'연속 성공 달력',exact:true}).waitFor();
    await page.evaluate(()=>document.fonts.ready);
    await page.waitForFunction(()=>!!document.querySelector('section[aria-labelledby=calendar-title] [data-slot=spinner]'));
    const snapshot=()=>page.evaluate(()=>{
      function rect(el){if(!el)return null;const r=el.getBoundingClientRect();return [r.x,r.y,r.width,r.height].map(n=>Math.round(n*100)/100)}
      const cal=document.querySelector('section[aria-labelledby=calendar-title]');
      const dist=document.querySelector('section[aria-labelledby=distribution-title]');
      return {
        intro:rect(document.querySelector('section[aria-label="현재 연속 성공"]')),
        metrics:rect(document.querySelector('main dl')),
        calendar:rect(cal.closest('[data-slot=card]')),
        calendarTable:rect(cal.querySelector('table')),
        distribution:rect(dist.closest('[data-slot=card]')),
        distributionRows:Array.from(dist.querySelectorAll('li')).map(rect),
        distributionTracks:Array.from(dist.querySelectorAll('li>:nth-child(2)')).map(rect),
        cookbook:rect(document.querySelector('main a[href="/cookbook"]')),
        phase:cal.querySelector('table')?'data':'loading',
      };
    });
    await page.screenshot({animations:'disabled'});
    const before=await snapshot();
    const sent=await page.evaluate(()=>window.qaShifts.length);
    open();
    await page.waitForFunction(() => !document.querySelector('section[aria-labelledby=calendar-title] [data-slot=spinner]'));
    await page.getByRole('table',{name:/연속 성공 달력/}).waitFor();
    await page.waitForTimeout(250);
    const after=await snapshot();
    const shifts=await page.evaluate((sent)=>window.qaShifts.slice(sent),sent);
    console.log(JSON.stringify({width,sampleCount,before,after,shifts}));
    await context.close();
  }
}finally{await browser.close()}
