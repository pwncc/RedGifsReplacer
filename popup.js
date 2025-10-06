(function(){
	var toggle=document.getElementById('toggle');
	var statusEl=document.getElementById('status');
	function setStatus(text){ statusEl.textContent=text||''; }
	function load(){
		try{
			chrome.storage.local.get({ enabled:true }, function(data){
				toggle.checked=!!data.enabled;
				setStatus(data.enabled? 'Enabled':'Disabled');
			});
		}catch(e){ toggle.checked=true; }
	}
	function save(){
		var enabled=!!toggle.checked;
		try{
			chrome.storage.local.set({ enabled: enabled }, function(){ setStatus(enabled? 'Enabled':'Disabled'); });
		}catch(e){}
	}
	toggle.addEventListener('change', save);
	document.addEventListener('DOMContentLoaded', load);
	load();
})();
