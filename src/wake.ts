/*
 * Copyright 2026 allurx
 * SPDX-License-Identifier: Apache-2.0
 */

import { Uniform, Vector2, Vector3 } from "three";

/**
 * Superimpose short-lived ripples in CSS pixels. Sampling by distance
 * keeps slow and fast pointer motion from emitting very different amounts of light.
 */
export function createWake() {
    const samples = Array.from({ length: 24 }, () => new Vector3());
    const count = new Uniform(0);
    const viewport = new Uniform(new Vector2());
    const now = new Uniform(0);
    const lifetime = 0.65;

    function move(x: number, y: number) {
        const t = performance.now() / 1000;
        const head = samples[0];
        if (head && count.value && Math.hypot(x - head.x, y - head.y) < 14 && t - head.z < 0.08) return;
        const next = samples.pop();
        if (next) samples.unshift(next.set(x, y, t));
        count.value = Math.min(count.value + 1, samples.length);
    }

    function update(width: number, height: number) {
        viewport.value.set(width, height);
        now.value = performance.now() / 1000;
        while (count.value && now.value - (samples[count.value - 1]?.z ?? 0) > lifetime) count.value--;
    }

    return {
        move,
        update,
        clear() {
            count.value = 0;
        },
        uniforms: { trail: new Uniform(samples), trailCount: count, viewport, now },
        declarations: `
            uniform vec3 trail[${samples.length}];
            uniform int trailCount;
            uniform vec2 viewport;
            uniform float now;
            vec3 refractWake(vec2 uv,vec3 base){
                if(trailCount==0) return base;
                vec2 p=uv*viewport;
                vec2 slope=vec2(0.);
                float crest=0.;
                for(int i=0;i<trailCount;i++){
                    vec2 d=p-trail[i].xy;
                    float age=(now-trail[i].z)/${lifetime};
                    float r=length(d);
                    float x=(r-age*148.)/(20.+20.*age);
                    if(abs(x)>3.) continue;
                    float weight=smoothstep(0.,.13,age)*(1.-smoothstep(.08,1.,age));
                    weight*=1.-smoothstep(.65,1.,float(i)/${samples.length}.);
                    float envelope=weight*exp(-.86*x*x);
                    slope+=d/max(10.,r)*sin(x*2.85)*envelope;
                    crest+=cos(x*2.85)*envelope;
                }
                float intensity=length(slope);
                if(intensity+abs(crest)<.002) return base;
                vec2 delta=slope*5./(1.+.35*intensity)/viewport;
                vec3 bent=texture2D(colorMap,uv+delta).rgb;
                bent.r=texture2D(colorMap,uv+delta*1.28).r;
                bent.b=texture2D(colorMap,uv+delta*.72).b;
                vec3 rim=vec3(.016,.053,.084)*max(0.,crest)+vec3(.031,.008,.045)*max(0.,-crest);
                return mix(base,bent,smoothstep(0.,1.,intensity)*.78)+rim/(1.+.26*abs(crest));
            }
        `,
    };
}
