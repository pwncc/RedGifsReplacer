(function(){
	try{
		var handler=function(details){
			var headers=[];
			var req=details.requestHeaders||[];
			for(var i=0;i<req.length;i++){
				var h=req[i];
				var n=(h.name||'').toLowerCase();
				if(n==='referer'||n==='origin') continue;
				headers.push(h);
			}
			headers.push({name:'Referer',value:'https://www.redgifs.com/'});
			headers.push({name:'Origin',value:'https://www.redgifs.com'});
			return {requestHeaders:headers};
		};
		if(chrome&&chrome.webRequest&&chrome.webRequest.onBeforeSendHeaders){
			chrome.webRequest.onBeforeSendHeaders.addListener(
				handler,
				{urls:['https://media.redgifs.com/*']},
				['blocking','requestHeaders']
			);
		}
	}catch(e){}
})();
