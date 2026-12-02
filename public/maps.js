export function hasCoords({lat,lng}) {
  return [lat,lng].every((value,index)=>value != null && String(value).trim()!=='' &&
    Number.isFinite(Number(value)) && Math.abs(Number(value))<=[90,180][index]);
}
export function parseCoordinates(text) {
  const match=/^\s*([+-]?\d+(?:\.\d+)?)\s*,\s*([+-]?\d+(?:\.\d+)?)\s*$/.exec(text);
  if (!match) return null;
  const coords={lat:Number(match[1]),lng:Number(match[2])};
  return hasCoords(coords) ? coords : null;
}
const coordinatePair = ({lat,lng}) => lat+','+lng;
export function mapsLink(data) {
  const coords=hasCoords(data);
  const params = new URLSearchParams({api:'1',query:coords ? coordinatePair(data) : [data.place,data.address].filter(Boolean).join(' ') || data.title});
  if (!coords && data.placeId) params.set('query_place_id',data.placeId);
  return 'https://www.google.com/maps/search/?'+params;
}
export function directionsLink(from,to) {
  return 'https://www.google.com/maps/dir/?'+new URLSearchParams({api:'1',origin:coordinatePair(from),destination:coordinatePair(to)});
}
function addTiles(leaflet,map,onError) {
  leaflet.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png',{
    attribution:'&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> 기여자'
  }).on('tileerror',onError).addTo(map);
}
export async function drawMap(node,entries,details,status) {
  let map;
  try {
    const leaflet = await window.travelMapLibrary();
    if (!node.isConnected) return;
    node.textContent = '';
    node.classList.add('ready');
    map = leaflet.map(node,{scrollWheelZoom:false,maxZoom:19});
    const points=entries.map(({data})=>[Number(data.lat),Number(data.lng)]);
    // Keep routes crossing the date line on the short side of the map.
    for (let i=1;i<points.length;i++) points[i][1]+=360*Math.round((points[i-1][1]-points[i][1])/360);
    map.fitBounds(points,{padding:[35,35],maxZoom:15});
    addTiles(leaflet,map,()=>{status.textContent='배경 지도를 불러오지 못했습니다. 번호와 연결선은 사용할 수 있습니다.';});
    for (let i=1;i<points.length;i++) {
      const segment=[points[i-1],points[i]];
      if (segment[0][0]===segment[1][0] && segment[0][1]===segment[1][1]) continue;
      const label=i+'번에서 '+(i+1)+'번까지 Google 지도 길찾기';
      const open=()=>window.open(directionsLink(entries[i-1].data,entries[i].data),'_blank','noopener');
      const line=leaflet.polyline(segment,{color:'#2851c9',weight:5,interactive:false}).addTo(map);
      const target=leaflet.polyline(segment,{weight:22,opacity:0,className:'route-hit'}).addTo(map);
      target.on('click',open);
      const path=target.getElement();
      path?.setAttribute('tabindex','0');
      path?.setAttribute('role','link');
      path?.setAttribute('aria-label',label);
      path?.addEventListener('focus',()=>line.setStyle({color:'#192e76',weight:7}));
      path?.addEventListener('blur',()=>line.setStyle({color:'#2851c9',weight:5}));
      path?.addEventListener('keydown',event=>{if (event.key==='Enter') open();});
    }
    const duplicatePoints=new Map();
    entries.forEach((item,i)=>{
      const point=points[i];
      const key=point.join(',');
      const duplicate=duplicatePoints.get(key) || 0;
      duplicatePoints.set(key,duplicate+1);
      const title=(i+1)+'번 '+item.data.title;
      const offset=Math.ceil(duplicate/2)*(duplicate%2 ? 1 : -1)*36;
      const icon=leaflet.divIcon({className:'pin',html:String(i+1),iconSize:[34,34],iconAnchor:[17-offset,17],popupAnchor:[offset,-16]});
      leaflet.marker(point,{icon,title}).addTo(map).bindPopup(details(item),{maxWidth:235}).getElement()?.setAttribute('aria-label',title);
    });
    return ()=>map.remove();
  } catch {
    map?.remove();
    node.classList.remove('ready');
    node.textContent = '지도를 불러오지 못했습니다. 날짜나 탭을 다시 선택해 주세요.';
  }
}
export async function pickCoordinates(node,current,select,onTileError) {
  const leaflet=await window.travelMapLibrary();
  if (!node.isConnected) return;
  node.textContent='';
  node.classList.add('ready');
  const map=leaflet.map(node,{scrollWheelZoom:false,maxZoom:19}).setView([0,0],2);
  const pin=leaflet.circleMarker([0,0],{radius:9,weight:3,color:'#fff',fillColor:'#2851c9',fillOpacity:1,interactive:false});
  function show(coords,center=true) {
    if (!hasCoords(coords)) return;
    const point=[Number(coords.lat),Number(coords.lng)];
    pin.setLatLng(point).addTo(map);
    if (center) map.setView(point,15);
  }
  show(current);
  addTiles(leaflet,map,onTileError);
  map.on('click',event=>{
    const {lat,lng}=event.latlng.wrap();
    const coords={lat:Number(lat.toFixed(6)),lng:Number(lng.toFixed(6))};
    show(coords,false);
    select(coords);
  });
  return {show,remove:()=>map.remove()};
}
