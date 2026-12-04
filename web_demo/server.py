"""RouteRain local-only server. Python standard library; no account or GPS data."""
import argparse
import hashlib
import json
import math
import socket
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
from datetime import datetime, timezone
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

ROOT = Path(__file__).resolve().parent
WAYPOINTS = [[100.5018,13.7563],[100.9105,14.5289],[101.4167,14.7083],[102.0978,14.9799],[102.727,16.059],[102.835,16.4419]]
ROUTE_URL = 'https://router.project-osrm.org/route/v1/driving/' + ';'.join(','.join(map(str,p)) for p in WAYPOINTS) + '?overview=full&geometries=geojson&annotations=duration,distance&steps=false'
UA = 'RouteRain-LocalPrototype/0.5 (local route-weather planner)'
PUBLIC_FILES = {'index.html','APP.md','ui/index.html','ui/style.css','ui/core.js','ui/app.js','vendor/leaflet.js','vendor/leaflet.css','vendor/LICENSE-Leaflet.txt','data/route_osrm.json'}
route_lock = threading.Lock()
weather_lock = threading.Lock()
weather_cache = {}

def now_iso():
    return datetime.now(timezone.utc).isoformat()

def upstream(url):
    req = urllib.request.Request(url, headers={'User-Agent':UA,'Accept':'application/json'})
    with urllib.request.urlopen(req, timeout=22) as response:
        data = response.read(6_000_000)
        if len(data) >= 6_000_000:
            raise ValueError('Response too large')
        return json.loads(data)

def example_route_data():
    with route_lock:
        path = ROOT/'data'/'route_osrm.json'
        if path.exists() and time.time()-path.stat().st_mtime < 86400:
            return json.loads(path.read_text(encoding='utf-8'))
        data = upstream(ROUTE_URL)
        if data.get('code') != 'Ok' or not data.get('routes'):
            raise ValueError('No route returned')
        result = {'provider':'OSRM driving','retrievedAt':now_iso(),'motorcycleVerified':False,'route':data['routes'][0]}
        path.parent.mkdir(exist_ok=True)
        temporary=path.with_suffix('.tmp')
        temporary.write_text(json.dumps(result,ensure_ascii=False),encoding='utf-8')
        temporary.replace(path)
        return result

def parse_point(text):
    parts=text.split(',')
    if len(parts)!=2:raise ValueError('Expected latitude,longitude')
    lat,lon=map(float,parts)
    if not math.isfinite(lat) or not math.isfinite(lon) or not 5<=lat<=22 or not 97<=lon<=106:
        raise ValueError('Coordinates outside prototype scope')
    return lat,lon

def route_data(params=None):
    if not params:return example_route_data()
    if set(params)!={'origin','destination'} or any(len(v)!=1 for v in params.values()):
        raise ValueError('Expected origin and destination only')
    origin=parse_point(params['origin'][0]);destination=parse_point(params['destination'][0])
    phi1,phi2=map(math.radians,[origin[0],destination[0]])
    dlat=phi2-phi1;dlon=math.radians(destination[1]-origin[1])
    metres=6371000*2*math.asin(math.sqrt(math.sin(dlat/2)**2+math.cos(phi1)*math.cos(phi2)*math.sin(dlon/2)**2))
    if metres<50:raise ValueError('Origin and destination are too close')
    coordinates=';'.join(f'{p[1]:.6f},{p[0]:.6f}' for p in [origin,destination])
    url='https://router.project-osrm.org/route/v1/driving/'+coordinates+'?overview=full&geometries=geojson&annotations=duration,distance&steps=false&radiuses=1000;1000'
    data=upstream(url)
    if data.get('code')!='Ok' or not data.get('routes'):raise ValueError('No road route found; choose points closer to a road')
    waypoints=data.get('waypoints',[])
    if len(waypoints)!=2 or any(p.get('distance',float('inf'))>1000 for p in waypoints):
        raise ValueError('Selected point is too far from a road')
    stops=[{'name':name,'lat':p[0],'lon':p[1]} for name,p in zip(['ต้นทาง','ปลายทาง'],[origin,destination])]
    # User-selected routes remain in memory for this request; never save them to disk.
    return {'provider':'OSRM driving','retrievedAt':now_iso(),'motorcycleVerified':False,'stops':stops,'route':data['routes'][0]}

def forecast_data(params):
    lat = [float(x) for x in params.get('lat',[''])[0].split(',')]
    lon = [float(x) for x in params.get('lon',[''])[0].split(',')]
    if not 2 <= len(lat) <= 64 or len(lat)!=len(lon):
        raise ValueError('Expected 2 to 64 coordinate pairs')
    if any(not math.isfinite(x) or not 5<=x<=22 for x in lat) or any(not math.isfinite(x) or not 97<=x<=106 for x in lon):
        raise ValueError('Coordinates outside prototype scope')
    # The UI supplies fixed public sample points; reject values outside demo scope.
    query=urllib.parse.urlencode({'latitude':','.join(f'{x:.4f}' for x in lat),'longitude':','.join(f'{x:.4f}' for x in lon),'hourly':'precipitation_probability,precipitation','timezone':'Asia/Bangkok','forecast_days':7})
    key=hashlib.sha256(query.encode()).hexdigest()
    with weather_lock:
        found=weather_cache.get(key)
        if found and time.time()-found[0]<900:
            return found[1]
        raw=upstream('https://api.open-meteo.com/v1/forecast?'+query)
        result={'provider':'Open-Meteo','retrievedAt':now_iso(),'locations':raw if isinstance(raw,list) else [raw]}
        if len(weather_cache)>8:
            weather_cache.clear()
        weather_cache[key]=(time.time(),result)
        return result

# Photon is used moderately for endpoint search only. No grid/route-wide geocoding.
geocoder_lock=threading.Lock()
geocoder_cache={}
geocoder_last_request=0.0

def place_distance(a,b):
    lat1,lon1=a;lat2,lon2=b
    p1,p2=math.radians(lat1),math.radians(lat2)
    dlat=p2-p1;dlon=math.radians(lon2-lon1)
    value=math.sin(dlat/2)**2+math.cos(p1)*math.cos(p2)*math.sin(dlon/2)**2
    return 6371000*2*math.asin(math.sqrt(min(1,max(0,value))))

def place_features(raw):
    results=[]
    for feature in raw.get('features',[])[:20]:
        properties=feature.get('properties',{});coordinates=feature.get('geometry',{}).get('coordinates',[])
        if len(coordinates)<2:continue
        try:lat,lon=parse_point(f'{coordinates[1]},{coordinates[0]}')
        except (ValueError,TypeError):continue
        name=properties.get('name')
        if not isinstance(name,str) or not name.strip():continue
        context=[]
        for key in ['street','district','city','state']:
            value=properties.get(key)
            if isinstance(value,str) and value and value!=name and value not in context:context.append(value[:100])
        results.append({'name':name.strip()[:160],'lat':lat,'lon':lon,'context':' · '.join(context)[:240],'category':str(properties.get('osm_key',''))[:40],'type':str(properties.get('osm_value',''))[:60],'osmType':str(properties.get('osm_type',''))[:8]})
    return results

def geocoder_request(path,query):
    global geocoder_last_request
    settings_path=ROOT/'settings.json'
    settings=json.loads(settings_path.read_text(encoding='utf-8-sig')) if settings_path.exists() else {}
    config=settings.get('geocoder',{})
    if not config.get('enabled',True):raise ValueError('Place search is disabled')
    base=config.get('base_url','https://photon.komoot.io').rstrip('/')
    if base!='https://photon.komoot.io':raise ValueError('Unsupported geocoder provider')
    url=base+path+'?'+urllib.parse.urlencode(query)
    key=hashlib.sha256(url.encode()).hexdigest()
    if not geocoder_lock.acquire(timeout=3):raise ValueError('Place search is busy; retry later')
    try:
        cached=geocoder_cache.get(key)
        if cached and time.monotonic()-cached[0]<1800:return cached[1]
        gap=1.05-(time.monotonic()-geocoder_last_request)
        if gap>0:time.sleep(gap)
        geocoder_last_request=time.monotonic()
        raw=upstream(url)
        if not isinstance(raw,dict) or not isinstance(raw.get('features'),list):raise ValueError('Invalid geocoder response')
        if len(geocoder_cache)>=128:geocoder_cache.clear()
        geocoder_cache[key]=(time.monotonic(),raw)
        return raw
    finally:geocoder_lock.release()

def search_places(params):
    if set(params)!={'q'} or len(params['q'])!=1:raise ValueError('Expected one search query')
    query=params['q'][0].strip()
    if not 3<=len(query)<=120 or any(ord(c)<32 for c in query):raise ValueError('Search query must contain 3 to 120 characters')
    raw=geocoder_request('/api/',{'q':query,'limit':7,'bbox':'97,5,106,22'})
    return {'provider':'Photon / OpenStreetMap','results':place_features(raw)[:7]}

def reverse_place(params):
    if set(params)!={'lat','lon'} or any(len(v)!=1 for v in params.values()):raise ValueError('Expected one coordinate pair')
    lat,lon=parse_point(params['lat'][0]+','+params['lon'][0])
    raw=geocoder_request('/reverse',{'lat':f'{lat:.5f}','lon':f'{lon:.5f}','radius':0.1,'limit':10})
    categories={'amenity','tourism','shop','leisure','historic','office','railway','aeroway','healthcare','building','man_made'}
    matches=[]
    for candidate in place_features(raw):
        is_poi=candidate['category'] in categories or candidate['category']=='highway' and candidate['type']=='bus_stop'
        distance=place_distance((lat,lon),(candidate['lat'],candidate['lon']))
        if is_poi and distance<=75:matches.append({**candidate,'distanceMetres':round(distance,1)})
    matches.sort(key=lambda p:p['distanceMetres'])
    # Keep the original selected coordinate, never snap it to a named place.
    return {'provider':'Photon / OpenStreetMap','point':{'lat':lat,'lon':lon},'match':matches[0] if matches else None}

class Handler(SimpleHTTPRequestHandler):
    def log_request(self,code='-',size='-'):
        # Coordinates selected by the user do not belong in request logs.
        self.log_message('"%s %s" %s %s',self.command,urllib.parse.urlparse(self.path).path,str(code),str(size))

    def request_allowed(self):
        port=self.server.server_address[1]
        hosts={f'127.0.0.1:{port}',f'localhost:{port}'}
        origin=self.headers.get('Origin')
        if self.headers.get('Host') not in hosts or (origin and origin not in {f'http://{h}' for h in hosts}) or self.headers.get('Sec-Fetch-Site')=='cross-site':
            self.send_json(403,{'error':'Local same-origin requests only'})
            return False
        if len(self.path)>12000:
            self.send_json(414,{'error':'Request too long'})
            return False
        return True

    def public_file(self,raw_path):
        name=urllib.parse.unquote(raw_path).lstrip('/') or 'index.html'
        target=(ROOT/name).resolve()
        if name not in PUBLIC_FILES or not target.is_relative_to(ROOT.resolve()) or not target.is_file():
            self.send_error(404)
            return False
        return True

    def do_HEAD(self):
        if not self.request_allowed():return
        parsed=urllib.parse.urlparse(self.path)
        if not self.public_file(parsed.path):return
        super().do_HEAD()

    def do_GET(self):
        if not self.request_allowed():return
        parsed=urllib.parse.urlparse(self.path)
        if parsed.path=='/favicon.ico':
            self.send_response(204);self.end_headers();return
        if parsed.path.startswith('/api/'):
            if parsed.path not in ['/api/route','/api/forecast','/api/health','/api/places','/api/place-name']:
                self.send_json(404,{'error':'Not found'});return
            try:
                if parsed.path=='/api/health':data={'ok':True}
                elif parsed.path=='/api/route':data=route_data(urllib.parse.parse_qs(parsed.query,keep_blank_values=True))
                elif parsed.path=='/api/places':data=search_places(urllib.parse.parse_qs(parsed.query,keep_blank_values=True))
                elif parsed.path=='/api/place-name':data=reverse_place(urllib.parse.parse_qs(parsed.query,keep_blank_values=True))
                else:data=forecast_data(urllib.parse.parse_qs(parsed.query))
                self.send_json(200,data)
            except ValueError as exc:
                self.send_json(400,{'error':str(exc)})
            except (urllib.error.URLError,TimeoutError,OSError) as exc:
                self.send_json(502,{'error':'Upstream unavailable','detail':type(exc).__name__})
            except Exception as exc:
                self.send_json(502,{'error':'Invalid upstream response','detail':type(exc).__name__})
            return
        if not self.public_file(parsed.path):return
        super().do_GET()

    def send_json(self,status,data):
        raw=json.dumps(data,ensure_ascii=False).encode('utf-8')
        self.send_response(status)
        self.send_header('Content-Type','application/json; charset=utf-8')
        self.send_header('Content-Length',str(len(raw)))
        self.send_header('Cache-Control','no-store')
        self.end_headers()
        try:self.wfile.write(raw)
        except (BrokenPipeError,ConnectionResetError):pass

    def end_headers(self):
        self.send_header('X-Content-Type-Options','nosniff')
        self.send_header('X-Frame-Options','DENY')
        self.send_header('Referrer-Policy','strict-origin-when-cross-origin')
        super().end_headers()

    def list_directory(self,path):
        self.send_error(404);return None

class LocalServer(ThreadingHTTPServer):
    allow_reuse_address=False
    allow_reuse_port=False
    def server_bind(self):
        if hasattr(socket,'SO_EXCLUSIVEADDRUSE'):
            self.socket.setsockopt(socket.SOL_SOCKET,socket.SO_EXCLUSIVEADDRUSE,1)
        super().server_bind()

if __name__=='__main__':
    parser=argparse.ArgumentParser()
    parser.add_argument('--port',type=int,default=8766)
    parser.add_argument('--prefetch',action='store_true')
    args=parser.parse_args()
    if args.prefetch:
        data=route_data()
        print(json.dumps({'metres':data['route']['distance'],'seconds':data['route']['duration'],'vertices':len(data['route']['geometry']['coordinates'])}))
    else:
        http=LocalServer(('127.0.0.1',args.port),partial(Handler,directory=str(ROOT)))
        print(f'RouteRain http://127.0.0.1:{args.port}',flush=True)
        http.serve_forever()
