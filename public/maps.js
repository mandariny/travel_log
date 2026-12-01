let loading;
export function googleMaps(config) {
  if (!config.mapsKey) return Promise.reject(Error('Google 지도 설정이 필요합니다.'));
  if (!loading) loading = new Promise((resolve,reject) => {
    const script = document.createElement('script');
    const timeout = setTimeout(()=>reject(Error('지도 요청 시간이 초과되었습니다.')),12000);
    window.travelMapReady = () => {clearTimeout(timeout);resolve(window.google.maps);};
    window.gm_authFailure = () => {
      clearTimeout(timeout);
      document.querySelectorAll('.map').forEach(node=>{node.classList.remove('ready');node.textContent='Google 지도 인증에 실패했습니다. 아래 장소 링크를 이용하세요.';});
      reject(Error('Google 지도 인증에 실패했습니다.'));
    };
    script.onerror = () => {clearTimeout(timeout);reject(Error('Google 지도 연결에 실패했습니다.'));};
    script.src = 'https://maps.googleapis.com/maps/api/js?'+new URLSearchParams({
      key:config.mapsKey,callback:'travelMapReady',loading:'async',language:'ko',v:'weekly'
    });
    document.head.append(script);
  });
  return loading;
}
export function mapsLink(data) {
  const coords = data.lat != null && data.lat !== '' && data.lng != null && data.lng !== '';
  const params = new URLSearchParams({api:'1',query:coords ? data.lat+','+data.lng : [data.place,data.address].filter(Boolean).join(' ') || data.title});
  if (data.placeId) params.set('query_place_id',data.placeId);
  return 'https://www.google.com/maps/search/?'+params;
}
export async function drawMap(node,entries,config,clock) {
  try {
    const api = await googleMaps(config);
    const [{Map,InfoWindow},{AdvancedMarkerElement},{LatLngBounds}] = await Promise.all(
      ['maps','marker','core'].map(name=>api.importLibrary(name)));
    if (!node.isConnected) return;
    const markers = (await Promise.all(entries.map(async entry => {
      const {data} = entry.item;
      if (data.lat != null && data.lat !== '' && data.lng != null && data.lng !== '') return {...entry,position:{lat:Number(data.lat),lng:Number(data.lng)}};
      try {
        const {Place} = await api.importLibrary('places');
        const place = new Place({id:data.placeId});
        await place.fetchFields({fields:['location','displayName']});
        return place.location ? {...entry,position:place.location,label:place.displayName} : null;
      } catch {return null;}
    }))).filter(Boolean);
    if (!node.isConnected) return;
    if (!markers.length) throw Error('Google 지도에서 장소 좌표를 불러오지 못했습니다.');
    node.textContent = '';
    node.classList.add('ready');
    const map = new Map(node,{mapId:config.mapId || 'DEMO_MAP_ID',mapTypeControl:false,streetViewControl:false,fullscreenControl:false});
    const info = new InfoWindow();
    const bounds = new LatLngBounds();
    for (const {item,index,position,label} of markers) {
      const data = item.data;
      bounds.extend(position);
      const pin = document.createElement('span');
      pin.className = 'pin';pin.textContent = String(index);
      const marker = new AdvancedMarkerElement({map,position,content:pin,title:data.place || label || data.title,gmpClickable:true});
      marker.addEventListener('gmp-click',()=>{
        const card = document.createElement('div');
        card.className = 'map-card';
        const title = document.createElement('strong');
        title.textContent = data.place || label || data.title;
        const time = document.createElement('p');time.textContent = clock(data);
        const link = document.createElement('a');
        link.href = mapsLink(data);link.target='_blank';link.rel='noopener';link.textContent='Google 지도에서 열기';
        card.append(title,time,link);
        info.setContent(card);info.open({map,anchor:marker});
      });
    }
    if (markers.length === 1) {map.setCenter(bounds.getCenter());map.setZoom(15);}
    else map.fitBounds(bounds,45);
  } catch (error) {
    node.classList.remove('ready');
    node.textContent = error.message+' 아래 장소 목록을 이용할 수 있습니다.';
  }
}
export async function searchPlaces(query,config) {
  const api = await googleMaps(config);
  const {Place} = await api.importLibrary('places');
  const {places} = await Place.searchByText({textQuery:query,fields:['id','displayName','formattedAddress','location'],maxResultCount:6,language:'ko'});
  return places.filter(place=>place.location).map(place=>({placeId:place.id,place:place.displayName,address:place.formattedAddress,
    lat:place.location.lat(),lng:place.location.lng()}));
}
