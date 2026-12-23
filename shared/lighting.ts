/*
 * Copyright 2026 allurx
 * SPDX-License-Identifier: Apache-2.0
 */

import * as THREE from "three";

interface LightEffect {
    uniforms: Record<string, THREE.IUniform>;
    declarations: string;
    fragment: string;
}

/**
 * Resolve ambient occlusion and reflected highlights in linear light.
 * Render directly on devices that cannot draw to floating-point attachments.
 */
export function createLighting(
    renderer: THREE.WebGLRenderer,
    camera: THREE.OrthographicCamera | THREE.PerspectiveCamera,
    effect?: LightEffect
) {
    if (!renderer.extensions.has("EXT_color_buffer_float")) return null;
    const target = new THREE.WebGLRenderTarget(1, 1, {
        type: THREE.HalfFloatType,
        depthTexture: new THREE.DepthTexture(1, 1),
        samples: Math.min(2, renderer.capabilities.maxSamples),
    });
    const pass = new THREE.Scene();
    const span = new THREE.Uniform(new THREE.Vector2());
    const material = new THREE.ShaderMaterial({
        depthTest: false,
        depthWrite: false,
        defines: camera instanceof THREE.PerspectiveCamera ? { PERSPECTIVE: 1 } : {},
        uniforms: {
            colorMap: new THREE.Uniform(target.texture),
            depthMap: new THREE.Uniform(target.depthTexture),
            span,
            nearPlane: new THREE.Uniform(camera.near),
            depthRange: new THREE.Uniform(camera.far - camera.near),
            ...effect?.uniforms,
        },
        vertexShader: `
            varying vec2 screen;
            void main(){
                screen=uv;
                gl_Position=vec4(position.xy,0.,1.);
            }
        `,
        fragmentShader: `
            uniform sampler2D colorMap,depthMap;
            uniform vec2 span;
            uniform float depthRange,nearPlane;
            ${effect?.declarations ?? ""}
            varying vec2 screen;
            float distanceAt(vec2 p){
                float z=texture2D(depthMap,p).r;
                #ifdef PERSPECTIVE
                    return nearPlane*(nearPlane+depthRange)/(nearPlane+(1.-z)*depthRange);
                #else
                    return z*depthRange;
                #endif
            }

            void main(){
                vec3 base=texture2D(colorMap,screen).rgb;
                vec3 reflected=vec3(0.);
                float depth=distanceAt(screen);
                float occlusion=0.;
                if(depth<depthRange-1.){
                    vec2 size=span;
                    #ifdef PERSPECTIVE
                    size*=depth;
                    #endif
                    vec2 pixel=1./vec2(textureSize(depthMap,0));
                    // Use the neighbour on the same surface at a silhouette.
                    vec2 forward=vec2(distanceAt(screen+vec2(pixel.x,0.)),distanceAt(screen+vec2(0.,pixel.y)))-depth;
                    vec2 back=depth-vec2(distanceAt(screen-vec2(pixel.x,0.)),distanceAt(screen-vec2(0.,pixel.y)));
                    vec2 slope=mix(back,forward,lessThan(abs(forward),abs(back)))/(pixel*size);
                    vec3 normal=normalize(vec3(slope,1.));
                    float jitter=fract(52.982*fract(dot(gl_FragCoord.xy,vec2(.06711,.00584))));
                    float a=jitter*1.1;
                    vec2 ray=vec2(cos(a),sin(a));
                    for(int i=0;i<16;i++){
                        float f=(float(i)+jitter)/16.;
                        float radius=.038+.55*f*f;
                        vec2 offset=ray*radius;
                        vec2 uv=screen+offset/size;
                        vec3 diff=vec3(offset,depth-distanceAt(uv));
                        float contribution=max(0.,dot(normal,normalize(diff))-.095);
                        occlusion+=contribution*(1.-smoothstep(.22,.85,length(diff)));
                        reflected+=max(vec3(0.),texture2D(colorMap,uv).rgb-.7);
                        ray=mat2(-.73737,.67549,-.67549,-.73737)*ray;
                    }
                }
                base*=exp(-occlusion*vec3(.162,.165,.17));
                base+=reflected*.023;
                ${effect?.fragment ?? ""}
                gl_FragColor=vec4(base,1.);
                #include <tonemapping_fragment>
                #include <colorspace_fragment>
            }
        `,
    });
    const screen = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), material);
    screen.frustumCulled = false;
    pass.add(screen);
    function render(scene: THREE.Scene) {
        target.setSize(renderer.domElement.width, renderer.domElement.height);
        const projection = camera.projectionMatrix.elements;
        span.value.set(2 / projection[0], 2 / projection[5]);
        renderer.setRenderTarget(target);
        renderer.render(scene, camera);
        renderer.setRenderTarget(null);
        renderer.render(pass, camera);
    }
    function dispose() {
        target.dispose();
        screen.geometry.dispose();
        material.dispose();
    }
    return { render, dispose, pass, image: target.texture };
}
