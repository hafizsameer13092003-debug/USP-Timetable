// Do not put the password here. Add ADMIN_PASSWORD in Project Settings > Script properties
var HEAD = ['Date','Subject','Topic covered','Last date','Teacher instructions'];
function diaryTab(){var ss=SpreadsheetApp.getActive(),sh=ss.getSheetByName('Diary')||ss.insertSheet('Diary');if(!sh.getLastRow())sh.appendRow(HEAD);return sh}
function safe(v){v=String(v||'').slice(0,500);return /^[=+\-@\d]/.test(v)?"'"+v:v}
function out(t){return ContentService.createTextOutput(t)}
function changeTab(){var ss=SpreadsheetApp.getActive(),sh=ss.getSheetByName('AppChanges')||ss.insertSheet('AppChanges');if(!sh.getLastRow())sh.appendRow(['Date','Type','Details','Time']);return sh}
function doGet(e){var rows=(e&&e.parameter.tab=='changes'?changeTab():diaryTab()).getDataRange().getDisplayValues();
  return out(rows.map(function(r){return r.map(function(c){return '"'+c.replace(/"/g,'""')+'"'}).join(',')}).join('\n'))}
function doPost(e){
  var d=JSON.parse(e.postData.contents),cache=CacheService.getScriptCache(),fails=+cache.get('fails')||0;
  var pass=PropertiesService.getScriptProperties().getProperty('ADMIN_PASSWORD');
  if(fails>=8)return out('Too many wrong attempts. Wait 15 minutes.');
  if(!pass||d.pass!==pass){cache.put('fails',String(fails+1),900);return out('Wrong password')}
  if(d.type=='diary'){var sh=diaryTab(),h=sh.getRange(1,1,1,sh.getLastColumn()).getValues()[0].map(function(x){return String(x).toLowerCase()});
    if(h.indexOf('last date')<0){h.push('last date');sh.getRange(1,h.length).setValue('Last date')}
    var keys=[[/^date|tareekh/,d.date],[/subject/,d.subject],[/topic|parhaya/,d.topic],[/^last date/,d.last],[/instruction|hidayat/,d.tip]];
    sh.appendRow(h.map(function(x){for(var i=0;i<keys.length;i++)if(keys[i][0].test(x))return safe(keys[i][1]);return ''}));return out('OK')}
  if(d.type=='change'){changeTab().appendRow([d.date,d.kind,d.detail,d.time].map(safe));return out('OK')}
  if(d.type=='notice'){
    d.text=d.kind+' · '+d.name+': '+d.detail;
    var sheets=SpreadsheetApp.getActive().getSheets();
    for(var i=0;i<sheets.length;i++){
      var last=sheets[i].getLastColumn();if(!last)continue;
      var h=sheets[i].getRange(1,1,1,last).getValues()[0].map(function(x){return String(x).toLowerCase()});
      var n=h.findIndex(function(x){return x.indexOf('notice')>-1});if(n<0)continue;
      var row=h.map(function(){return ''});row[n]=safe(d.text);
      var k=h.findIndex(function(x){return /aakhri|deadline|due/.test(x)});if(k>-1&&d.due)row[k]=safe(d.due);
      sheets[i].appendRow(row);return out('OK')}
    return out('Notice tab not found')}
  return out('OK')
}
