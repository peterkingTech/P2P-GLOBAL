// The Missions Discovery Map page (owner brief 2026-12-14). One page for phones (inside a WebView) and the web (inside
// an iframe) so both behave the same: MapLibre GL JS (open source) + OpenFreeMap vector tiles (free, no key, commercial
// use allowed; MapLibre adds the required "OpenFreeMap © OpenMapTiles Data from OpenStreetMap" credit itself).
// Clustering is MapLibre's own (GeoJSON source cluster). Nothing about the viewer leaves this page except the messages
// below; the "you are here" dot is drawn locally only.
//
// In  (window.__p2p(msg) on phones, postMessage({__p2pin:1,...}) on the web):
//   {type:"points", features}  {type:"flyTo", lat, lng, zoom}  {type:"fit", bbox:[w,s,e,n]}  {type:"me", lat, lng}
//   {type:"select", id|null}   {type:"pin", lat, lng}
// Out (ReactNativeWebView.postMessage / parent.postMessage({__p2pmap:1,...})):
//   {type:"ready"} {type:"viewport", bbox, zoom, center} {type:"select", id, kind} {type:"tap", lat, lng} {type:"error", message}

export interface MapHtmlOptions { dark: boolean; brand: string; pick?: boolean; start?: { lat: number; lng: number; zoom: number } | null }

export function missionMapHtml(o: MapHtmlOptions): string {
  const style = o.dark ? "https://tiles.openfreemap.org/styles/dark" : "https://tiles.openfreemap.org/styles/liberty";
  const start = o.start ?? { lat: 15, lng: 10, zoom: 1.4 };
  const bg = o.dark ? "#0E1116" : "#EEF2F6";
  return `<!DOCTYPE html><html><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=1, user-scalable=no">
<link rel="stylesheet" href="https://unpkg.com/maplibre-gl@5/dist/maplibre-gl.css">
<style>html,body,#map{margin:0;padding:0;width:100%;height:100%;background:${bg};overflow:hidden}
.maplibregl-ctrl-attrib{font:11px -apple-system,Segoe UI,Roboto,sans-serif}
#err{position:absolute;top:40%;left:0;right:0;text-align:center;font:14px -apple-system,Segoe UI,Roboto,sans-serif;color:${o.dark ? "#ccc" : "#333"};display:none;padding:0 24px}</style>
</head><body><div id="map"></div><div id="err">The map couldn't load. Check your connection.</div>
<script src="https://unpkg.com/maplibre-gl@5/dist/maplibre-gl.js"></script>
<script>
(function(){
  var send=function(m){try{if(window.ReactNativeWebView){window.ReactNativeWebView.postMessage(JSON.stringify(m));}else{parent.postMessage(Object.assign({__p2pmap:1},m),"*");}}catch(e){}};
  if(!window.maplibregl){document.getElementById("err").style.display="block";send({type:"error",message:"map library"});return;}
  var PICK=${o.pick ? "true" : "false"}, BRAND=${JSON.stringify(o.brand)};
  var map=new maplibregl.Map({container:"map",style:${JSON.stringify(style)},center:[${start.lng},${start.lat}],zoom:${start.zoom},attributionControl:{compact:true},dragRotate:false,pitchWithRotate:false});
  map.touchZoomRotate.disableRotation();
  var empty={type:"FeatureCollection",features:[]}, selected=null, pinMarker=null, meMarker=null, timer=null;
  function viewport(){clearTimeout(timer);timer=setTimeout(function(){var b=map.getBounds(),c=map.getCenter();send({type:"viewport",bbox:[b.getWest(),b.getSouth(),b.getEast(),b.getNorth()],zoom:map.getZoom(),center:{lat:c.lat,lng:c.lng}});},350);}
  map.on("load",function(){
    map.addSource("missions",{type:"geojson",data:empty,cluster:true,clusterRadius:48,clusterMaxZoom:15,promoteId:"id"});
    map.addLayer({id:"clusters",type:"circle",source:"missions",filter:["has","point_count"],paint:{"circle-color":BRAND,"circle-opacity":0.9,"circle-stroke-width":3,"circle-stroke-color":"rgba(255,255,255,0.85)","circle-radius":["step",["get","point_count"],17,10,22,50,28]}});
    map.addLayer({id:"cluster-count",type:"symbol",source:"missions",filter:["has","point_count"],layout:{"text-field":["get","point_count_abbreviated"],"text-size":13,"text-font":["Noto Sans Bold"]},paint:{"text-color":"#ffffff"}});
    map.addLayer({id:"approx",type:"circle",source:"missions",filter:["all",["!",["has","point_count"]],["==",["get","approximate"],true]],paint:{"circle-color":["get","color"],"circle-opacity":0.16,"circle-radius":["interpolate",["linear"],["zoom"],3,8,10,26,14,60],"circle-stroke-width":1,"circle-stroke-color":["get","color"],"circle-stroke-opacity":0.5}});
    map.addLayer({id:"points",type:"circle",source:"missions",filter:["!",["has","point_count"]],paint:{"circle-color":["get","color"],"circle-radius":["case",["boolean",["feature-state","selected"],false],11,8],"circle-stroke-width":["case",["boolean",["feature-state","selected"],false],4,2.5],"circle-stroke-color":"#ffffff"}});
    map.on("click","clusters",function(e){var f=e.features[0];map.getSource("missions").getClusterExpansionZoom(f.properties.cluster_id).then(function(z){map.easeTo({center:f.geometry.coordinates,zoom:z+0.3});});});
    map.on("click","points",function(e){var f=e.features[0];setSel(f.properties.id);send({type:"select",id:f.properties.id,kind:f.properties.ptype});});
    ["clusters","points"].forEach(function(l){map.on("mouseenter",l,function(){map.getCanvas().style.cursor="pointer";});map.on("mouseleave",l,function(){map.getCanvas().style.cursor="";});});
    map.on("click",function(e){var hit=map.queryRenderedFeatures(e.point,{layers:["clusters","points"]});if(hit.length)return;if(PICK){setPin(e.lngLat.lat,e.lngLat.lng);send({type:"tap",lat:e.lngLat.lat,lng:e.lngLat.lng});}else{setSel(null);send({type:"select",id:null});}});
    map.on("moveend",viewport);
    send({type:"ready"});viewport();
  });
  map.on("error",function(e){if(e&&e.error&&/style/i.test(String(e.error.message||""))){document.getElementById("err").style.display="block";send({type:"error",message:String(e.error.message||"")});}});
  function setSel(id){if(selected!==null){try{map.setFeatureState({source:"missions",id:selected},{selected:false});}catch(e){}}selected=id;if(id!==null){try{map.setFeatureState({source:"missions",id:id},{selected:true});}catch(e){}}}
  function dot(color,size){var el=document.createElement("div");el.style.cssText="width:"+size+"px;height:"+size+"px;border-radius:50%;background:"+color+";border:3px solid #fff;box-shadow:0 0 0 6px rgba(0,0,0,0.12)";return el;}
  function setPin(lat,lng){if(!pinMarker){pinMarker=new maplibregl.Marker({color:BRAND});}pinMarker.setLngLat([lng,lat]).addTo(map);}
  function handle(m){
    if(!m||!m.type)return;
    if(m.type==="points"){var go=function(){var s=map.getSource("missions");if(!s){return setTimeout(go,200);}s.setData({type:"FeatureCollection",features:m.features||[]});if(selected!==null)setSel(selected);};go();}
    else if(m.type==="flyTo"){map.flyTo({center:[m.lng,m.lat],zoom:m.zoom==null?map.getZoom():m.zoom,speed:1.4,essential:true});}
    else if(m.type==="fit"){var b=m.bbox;map.fitBounds([[b[0],b[1]],[b[2],b[3]]],{padding:40,maxZoom:15,duration:900});}
    else if(m.type==="me"){if(!meMarker){meMarker=new maplibregl.Marker({element:dot("#1E88FF",16)});}meMarker.setLngLat([m.lng,m.lat]).addTo(map);}
    else if(m.type==="select"){setSel(m.id==null?null:m.id);}
    else if(m.type==="pin"){setPin(m.lat,m.lng);}
  }
  window.__p2p=handle;
  window.addEventListener("message",function(e){var d=e.data;if(d&&d.__p2pin)handle(d);});
})();
</script></body></html>`;
}
