// SPDX-License-Identifier: Apache-2.0
// A small spectral ray marcher for the Clair local design study.
#include <algorithm>
#include <array>
#include <atomic>
#include <cmath>
#include <cstdint>
#include <cstdio>
#include <cstdlib>
#include <thread>
#include <string_view>
#include <vector>

using std::min;
using std::max;
using std::abs;
constexpr float precision=.00005f;
struct V {
    float x,y,z;
    V operator+(V b)const{return {x+b.x,y+b.y,z+b.z};}
    V operator-(V b)const{return {x-b.x,y-b.y,z-b.z};}
    V operator*(float k)const{return {x*k,y*k,z*k};}
    float channel(int k)const{return k==0?x:k==1?y:z;}
};
float dot(V a,V b){return a.x*b.x+a.y*b.y+a.z*b.z;}
V normalize(V a){return a*(1/std::sqrt(dot(a,a)));}
float sq(float x){return x*x;}
float gauss(float x){return std::exp(-x*x);}
float sat(float x){return std::clamp(x,0.f,1.f);}
float smooth(float a,float b,float x){float t=sat((x-a)/(b-a));return t*t*(3-2*t);}
float mix(float a,float b,float f){return a+(b-a)*f;}
V mix(V a,V b,float f){return a+(b-a)*f;}
float random01(uint32_t i){
    i^=i>>16; i*=0x7feb352d; i^=i>>15; i*=0x846ca68b; i^=i>>16;
    return i*2.3283064e-10f;
}
bool dark=false;
struct Ray {V p,d;};
struct Ribbon {
    float cx,cy,zc,a,b,rot;
    float width,height,edge,tilt,twist,taper,warp;
    V extinction;
    float cs=std::cos(rot),sn=std::sin(rot);

    // Warp the elliptical spine before sweeping a gently convex profile.
    // The cross section leans as it travels along the spine. Curved lips
    // redirect rays more strongly than the nearly parallel center faces.
    float distance(V p)const{
        float x=((p.x-cx)*cs+(p.y-cy)*sn)/a;
        float y=((p.y-cy)*cs-(p.x-cx)*sn)/b;
        x+=warp*(y*y-.35f);
        float r=std::sqrt(sq(x)+sq(y));
        float g=(r-1)*min(a,b);
        float w=width*(1+taper*x/std::sqrt(1+.165f*x*x));
        float dz=p.z-zc-.115f*x*y;
        float lean=tilt+twist*(x+.24f*y);
        float co=1/std::sqrt(1+sq(lean));
        float u=abs((g-lean*dz)*co);
        float v=abs((dz+lean*g)*co);
        float h=height-(height-edge)*.82f*sq(min(u/w,1.f));
        float du=u-w+edge,dv=v-h+edge;
        return (min(du,dv)<0?max(du,dv):std::sqrt(sq(du)+sq(dv)))-edge;
    }
    V normal(V p)const{
        constexpr float e=.00023f;
        V x{e,0,0},y{0,e,0},z{0,0,e};
        return normalize({distance(p+x)-distance(p-x),distance(p+y)-distance(p-y),distance(p+z)-distance(p-z)});
    }
    float march(Ray ray,bool internal=false)const{
        float t=.0f;
        if(!internal && ray.d.z<-.001f)t=max(0.f,(zc+.8f-ray.p.z)/ray.d.z);
        for(int i=0;i<90;i++){
            V p=ray.p+ray.d*t;
            if(abs(p.z-zc)>.82f && (p.z-zc)*ray.d.z>0.f)return -1;
            if(t>10.f)return -1;
            float d=distance(p)*(internal?-1.f:1.f);
            if(d<precision)return t;
            t+=d*.69f;
        }
        return -1;
    }
};

// Light is represented in linear RGB. The rear hemisphere is a cyclorama
// surrounded by luminous cards. The front is a large photographic softbox.
V studio(V p,V d){
    // White diffusion silk between a cobalt card and a warm bounce.
    if(d.z<-.001f){
        float t=(-1.6f-p.z)/d.z;
        float x=p.x+d.x*t,y=p.y+d.y*t;
        float a=x+.27f*y, b=y+.13f*x;
        if(dark){
            V col{.006f,.015f,.065f};
            col=col+V{.002f,.025f,.3f}*(gauss((x+.49f*y+1.23f)/.72f)*gauss((y-.1f)/1.27f));
            col=col+V{.008f,.28f,.5f}*(gauss((x+.37f+.4f*y)/.49f)*gauss((y+.87f)/.61f));
            col=col+V{.001f,.15f,.72f}*(gauss((x+.31f-.47f*y)/.23f)*gauss((y-1.1f)/.66f));
            col=col+V{.32f,.14f,.76f}*(gauss((x-.83f+.47f*y)/.69f)*gauss((y+.44f)/.59f));
            col=col+V{.7f,.18f,.11f}*(gauss((x-1.34f)/.51f)*gauss((y-.33f)/.21f));
            col=col+V{.95f,.4f,.23f}*(gauss((x-1.51f+.23f*y)/.2f)*gauss((y+.55f)/.24f));
            col=col+V{.55f,.84f,1.44f}*(gauss((abs(b+.26f*a)-1.66f)/.13f)*gauss(a/2.2f));
            col=col+V{.16f,.34f,1.2f}*(gauss((a+1.99f+.21f*b)/.22f)*gauss(b/2));
            return mix(col,{.004f,.009f,.05f},smooth(.46f,.025f,-d.z));
        }
        V col{.56f,.73f,1.06f};
        col=mix(col,{.04f,.27f,.88f},smooth(-.08f,-1.56f,a+.15f*y));
        col=mix(col,{.002f,.026f,.21f},smooth(-.78f,-1.87f,a+.35f*y));
        col=mix(col,{.06f,.67f,1.1f},smooth(-.04f,-1.57f,b-.19f*x)*.83f);
        col=mix(col,{.026f,.087f,.59f},smooth(.21f,1.21f,b-.22f*x));
        col=mix(col,{.25f,.24f,.63f},smooth(.42f,1.65f,x+.33f*y));
        col=mix(col,{.81f,.57f,.84f},gauss((x-1.33f)/.62f)*gauss((y+.36f)/.85f));
        col=mix(col,{1.45f,.72f,.46f},gauss((x-1.75f)/.44f)*gauss((y-.23f)/.52f));
        col=col+V{1.49f,.50f,.12f}*(gauss((x-1.49f+.31f*y)/.33f)*gauss((y+.43f)/.26f));
        col=mix(col,{.032f,.066f,.36f},smooth(1.1f,2.23f,abs(b)));
        col=col+V{.15f,.6f,.74f}*(gauss((x+.47f+.4f*y)/.52f)*gauss((y+.81f)/.82f));
        col=col+V{.16f,.53f,.91f}*(gauss((x+.41f-.47f*y)/.32f)*gauss((y-.73f)/.47f));
        col=col+V{2.5f,2.15f,1.63f}*(gauss((abs(b+.26f*a)-1.65f)/.19f)*gauss(a/3));
        col=col+V{.47f,.78f,1.04f}*(gauss((a+2.09f+.21f*b)/.19f)*gauss(b/2));
        col=mix(col,{.03f,.07f,.21f},smooth(.45f,.02f,-d.z));
        return col;
    }
    float u=.91f*d.x+.41f*d.y+.06f*p.x, v=.91f*d.y-.41f*d.x+.06f*p.y;
    if(dark){
        V col{.005f,.013f,.052f};
        col=col+V{.06f,.11f,.42f}*gauss((v+.35f)/.22f);
        col=col+V{1.11f,1.65f,3.44f}*(gauss((u+.55f)/.078f)*smooth(.88f,.45f,abs(v)));
        col=col+V{1.99f,2.94f,4.31f}*(gauss((v+.76f)/.033f)*gauss(u/.78f));
        col=col+V{3.11f,1.52f,.84f}*(gauss((d.z-.33f)/.038f)*smooth(-.3f,.6f,u));
        col=col+V{.055f,.012f,.31f}*smooth(.91f,.18f,abs(u-.5f*v));
        col=col+V{1.04f,.25f,.18f}*(gauss((d.x+.28f)/.21f)*gauss((d.y-.78f)/.19f));
        return col;
    }
    V col{.031f,.095f,.26f};
    col=mix(col,{.01f,.026f,.12f},smooth(.4f,.88f,abs(v)));
    col=col+V{.34f,.44f,.53f}*gauss((v+.32f)/.34f);
    col=col+V{3.2f,3.45f,3.6f}*(gauss((u+.57f)/.097f)*smooth(.88f,.45f,abs(v)));
    col=col+V{5.5f,5.7f,6.1f}*(gauss((v+.74f)/.04f)*gauss(u/.78f));
    col=col+V{5.9f,3.08f,1.92f}*(gauss((d.z-.33f)/.052f)*smooth(-.5f,.5f,u));
    col=col+V{.04f,.18f,.43f}*smooth(.91f,.18f,abs(u-.5f*v));
    col=col+V{2.47f,.95f,.6f}*(gauss((d.x+.28f)/.31f)*gauss((d.y-.78f)/.21f));
    return col;
}

// An area light illuminates the rear cyclorama through the three sheets.
// Store incident ray density in the plane, then sample through the lens.
struct Caustic {
    static constexpr int W=384,H=256;
    static constexpr float S=64.f;
    std::vector<float> flux=std::vector<float>(W*H,0.f);
    void splat(float x,float y,float power){
        x=x*S+W*.5f-.5f; y=y*S+H*.5f-.5f;
        if(x<0||y<0||x>=W-1||y>=H-1)return;
        int i=int(x),j=int(y);
        float a=x-i,b=y-j;
        flux[j*W+i]+=power*(1-a)*(1-b);
        flux[j*W+i+1]+=power*a*(1-b);
        flux[(j+1)*W+i]+=power*(1-a)*b;
        flux[(j+1)*W+i+1]+=power*a*b;
    }
    void diffuse(){
        std::vector<float> temp(W*H);
        for(int step:{1,W}){
            for(int i=0;i<W*H;i++) {
                float accum=0, count=0;
                for(int j=-6;j<=6;j++){
                    const float weight=gauss(j/3.1f);
                    const int origin=step==1 ? (i/W)*W : i%W;
                    const int limit=origin+(step==1 ? W-1 : W*(H-1));
                    accum+=weight*flux[std::clamp(i+step*j,origin,limit)];
                    count+=weight;
                }
                temp[i]=accum/count;
            }
            temp.swap(flux);
        }
    }
    float sample(float x,float y)const{
        float influence=smooth(2.88f,2.3f,abs(x))*smooth(1.89f,1.46f,abs(y));
        if(influence<=0)return 1;
        x=x*S+W*.5f-.5f; y=y*S+H*.5f-.5f;
        int i=int(x),j=int(y); float a=x-i,b=y-j;
        return mix(1.f,mix(mix(flux[j*W+i],flux[j*W+i+1],a),
                           mix(flux[(j+1)*W+i],flux[(j+1)*W+i+1],a),b),influence);
    }
};
struct Scene {
    Caustic caustic;

    // Front cobalt ribbon, lower water lens and rear violet ribbon.
    const std::array<Ribbon,3> sheets={{
        {-2.12f,-.2f,.93f, 1.51f,1.51f,-.61f, .47f,.223f,.097f, .26f,-.81f,-.08f,-.156f, {5.37f,1.49f,.15f}},
        {.29f,2.25f,.0f, 2.32f,1.66f,-.16f, .39f,.212f,.098f, .37f,-.77f,.28f,-.18f, {4.9f,.68f,.17f}},
        {1.34f,-1.21f,-.93f, 1.54f,1.16f,.58f, .31f,.173f,.068f, .24f,-.58f,-.28f,.14f, {1.8f,.975f,.249f}},
    }};

    // Snell refraction and unpolarized Fresnel reflection at each interface.
    // The transmitted ray crosses all sheets. Reflection samples the studio
    // directly except on total internal reflection, which continues in glass.
    float trace(Ray ray,int band,Ray* photon=nullptr)const {
        float radiance=0,throughput=1;
        constexpr float ior[3]={1.464f,1.467f,1.471f};
        for(const auto &sheet:sheets){
            if(ray.d.z>-.05f)break;
            bool internal=false;
            for(int bounce=0;bounce<10;bounce++){
                float dist=sheet.march(ray,internal);
                if(dist<0)break;
                if(internal)throughput*=std::exp(-dist*sheet.extinction.channel(band));
                if(throughput<.0005f)return radiance;
                V point=ray.p+ray.d*dist;
                V n=sheet.normal(point)*(internal?-1.f:1.f);
                float c=sat(-dot(n,ray.d));
                float k=internal?ior[band]:1/ior[band];
                float ct2=1-sq(k)*(1-c*c);
                V reflected=ray.d+n*(2*c);
                if(ct2<=0){
                    ray={point+n*.00035f,reflected}; continue;
                }
                float ct=std::sqrt(ct2);
                float fresnel=.5f*(sq((k*c-ct)/(k*c+ct))+sq((c-k*ct)/(c+k*ct)));
                if(!photon)radiance+=throughput*fresnel*studio(point,reflected).channel(band)*(internal?.55f:1.f);
                throughput*=1-fresnel;
                ray={point-n*.00035f,normalize(ray.d*k+n*(k*c-ct))};
                internal=!internal;
                if(!internal)break;
            }
        }
        if(photon){*photon=ray; return throughput;}
        V environment=studio(ray.p,ray.d);
        if(ray.d.z<-.01f){
            V p=ray.p+ray.d*((-1.6f-ray.p.z)/ray.d.z);
            float light=caustic.sample(p.x,p.y);
            float beam=min(2.f,max(0.f,(light-1.f)*.39f));
            environment=environment*(.75f+.25f*min(light,1.8f));
            if(dark)environment=environment+V{.034f,.16f,.47f}*beam;
            else environment=environment+V{.52f,.73f,.86f}*beam;
        }
        return radiance+throughput*environment.channel(band);
    }
    void illuminate(){
        constexpr int strata=2;
        constexpr float strength=1.f/(strata*strata);
        for(int y=0;y<Caustic::H*strata;y++)for(int x=0;x<Caustic::W*strata;x++){
            uint32_t seed=x*68413u+y*3029u;
            float dx=.09f+(random01(seed)-.5f)*.035f;
            float dy=.065f+(random01(seed+1)-.5f)*.035f;
            float tx=((x+.5f)/strata-Caustic::W*.5f)/Caustic::S;
            float ty=((y+.5f)/strata-Caustic::H*.5f)/Caustic::S;
            Ray exit{};
            float power=trace({{tx-3.6f*dx,ty-3.6f*dy,2.f},normalize({dx,dy,-1.f})},1,&exit);
            if(exit.d.z>=-.02f||power<=0)continue;
            V dest=exit.p+exit.d*((-1.6f-exit.p.z)/exit.d.z);
            caustic.splat(dest.x,dest.y,power*strength);
        }
        caustic.diffuse();
    }
};
struct RGB {unsigned char band[3];};
unsigned char tone(float channel,float grain){
    if(channel>.73f)channel=.73f+.27f*(1-std::exp(-3.7f*(channel-.73f)));
    float c=std::sqrt(max(0.f,channel));
    return (unsigned char)std::clamp(255.f*c+grain,0.f,255.f);
}
int main(int argc,char **argv){
    const bool fine=argc==7 && std::string_view(argv[6])=="--fine";
    if(argc!=6 && !fine){
        fprintf(stderr,"usage: optics output.rgb width height samples dark(0|1) [--fine]\n");
        return 1;
    }
    int width=atoi(argv[2]),height=atoi(argv[3]),samples=atoi(argv[4]),night=atoi(argv[5]);
    if(width<=0||width>8192||height<=0||height>8192||samples<1||samples>8)return 2;
    if(night!=0 && night!=1)return 2;
    dark=night==1;
    Scene scene;
    scene.illuminate();
    std::atomic<int> next{0};
    std::vector<RGB> rgb(width*height);
    std::vector<std::array<float,3>> film(width*height);
    const float aperture=fine?.0032f:.006f;
    auto worker=[&]{
        for(int y=next.fetch_add(1);y<height;y=next.fetch_add(1)) {
            if(fine && y%(height/8+1)==0)fprintf(stderr,"  row %d / %d\n",y,height);
            for(int x=0;x<width;x++){
                uint32_t seed=(y*width+x)*104729u;
                float c[3]={},lo[3]={100,100,100},hi[3]={};
                auto integrate=[&](int grid,int offset){
                    for(int i=0;i<grid;i++)for(int j=0;j<grid;j++){
                        int s=offset+13*(i*grid+j);
                        float u=2*(x+(i+.23f+.54f*random01(seed+s))/grid)/width-1;
                        float v=2*(y+(j+.23f+.54f*random01(seed+s+1))/grid)/height-1;
                        // Portrait uses a rotated camera and a wider field of view.
                        V eye=width>=height?V{u*1.6f,v,2.f}:V{v*1.81f,-u*.86f,2.f};
                        float focus=.76f;
                        float u1=(((j+i)%grid+random01(seed+s+9))/grid-.5f)*aperture;
                        float v1=((grid-1-i+random01(seed+s+8))/grid-.5f)*aperture;
                        V lens{u1,v1,0.f};
                        Ray ray{eye+lens*(2.f-focus), normalize(V{0,0,-1}-lens)};
                        for(int band=0;band<3;band++){
                            float energy=scene.trace(ray,band);
                            c[band]+=energy;
                            if(fine && !offset){
                                lo[band]=min(lo[band],energy);
                                hi[band]=max(hi[band],energy);
                            }
                        }
                    }
                };
                integrate(samples,0);
                int count=samples*samples;
                // Spend extra rays where a pixel crosses a glass/air boundary
                // or sees a glint. Reuse the first grid to avoid sampling bias.
                if(fine){
                    float contrast=0;
                    for(int band=0;band<3;band++)
                        contrast=max(contrast,std::sqrt(hi[band])-std::sqrt(lo[band]));
                    int extra=contrast>.17f?12:contrast>.056f?8:contrast>.015f?5:0;
                    if(extra)integrate(extra,9371);
                    count+=extra*extra;
                }
                float luminance=.23f*c[0]+.70f*c[1]+.07f*c[2];
                for(int band=0;band<3;band++)
                    film[y*width+x][band]=mix(c[band],luminance,dark?.034f:.117f)/count;
            }
        }
    };
    std::vector<std::thread> workers;
    int count=min(8u,max(1u,std::thread::hardware_concurrency()));
    for(int i=0;i<count;i++)workers.emplace_back(worker);
    for(auto &t:workers)t.join();
    // A pixel integrates a finite patch of the image. Filter in radiance
    // before highlight compression so thin, bright rims stay continuous.
    for(int y=0;y<height;y++)for(int x=0;x<width;x++){
        float grain=(random01((y*width+x)*104729u+732)-.5f)*(fine?.76f:1.24f)+.5f;
        float side=fine?.16f:.188f,mid=fine?.68f:.624f;
        for(int band=0;band<3;band++){
            float color=0;
            for(int i=-1;i<=1;i++)for(int j=-1;j<=1;j++){
                float weight=(i?side:mid)*(j?side:mid);
                color+=weight*film[std::clamp(y+i,0,height-1)*width+std::clamp(x+j,0,width-1)][band];
            }
            rgb[y*width+x].band[band]=tone(color,grain);
        }
    }
    auto f=fopen(argv[1],"wb"); if(!f)return 3;
    const auto n=fwrite(rgb.data(),sizeof(RGB),rgb.size(),f);fclose(f);return n==rgb.size()?0:4;
}
