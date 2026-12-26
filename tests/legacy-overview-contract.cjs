// VM test of the actual overview shortcut and scan/reset sections; no browser/network.
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),a=require('node:assert/strict');
const main=fs.readFileSync(path.join(__dirname,'../frontend/js/main.js'),'utf8');
const take=(start,end)=>{const i=main.indexOf(start),j=main.indexOf(end,i);a.ok(i>=0&&j>i);return main.slice(i,j)};
const links=['crop','risk','weather','plant','treatment','insurance','analytics','settings','constructor','invalid'].map(page=>({
 dataset:{overviewPage:page},addEventListener(name,fn){a.equal(name,'click');this.click=fn}
}));
const seen=[],focus=[];
const context={
 doc:{querySelectorAll(q){a.equal(q,'button[data-overview-page]');return links}},PAGE_TITLES:{crop:'Crop',risk:'Risk',weather:'Weather',plant:'Plant',treatment:'Treatment',insurance:'Insurance',analytics:'Analytics',settings:'Settings'},
 navigateTo:page=>seen.push(page),topbarTitle:{setAttribute:(k,v)=>focus.push([k,v]),focus:options=>focus.push(options.preventScroll)},
};
vm.createContext(context);
vm.runInContext(take('    // Overview shortcuts share','    // Restore last active page'),context);
links.forEach(link=>link.click());
a.deepEqual(seen,links.slice(0,8).map(s=>s.dataset.overviewPage));
a.equal(focus.length,16);a.deepEqual(focus[0],['tabindex','-1']);a.equal(focus[1],true);
const example={hidden:false,open:true},nodes={overviewRiskExample:example},get=id=>nodes[id]||(nodes[id]={style:{},textContent:''});
const state={doc:{getElementById:get},riskChartWrap:get('riskChartWrap'),chartLegend:get('chartLegend'),confDisplay:get('confidenceDisplay')};
vm.createContext(state);
vm.runInContext('{'+take("    riskChartWrap.style.display = 'none';","    doc.getElementById('riskHeading').textContent")+'}',state);
a.equal(example.hidden,true);a.equal(state.confDisplay.style.display,'flex');
vm.runInContext('{'+take('    // Reset risk chart','    // Reset advisory')+'}',state);
a.equal(example.hidden,false);a.equal(example.open,false);a.equal(state.confDisplay.style.display,'none');
a.equal(get('riskChip').textContent,'Example');
console.log('PASS actual overview shortcut routing/focus allowlist and sample->model->sample reset');
