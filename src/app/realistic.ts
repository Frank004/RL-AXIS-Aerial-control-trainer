import * as THREE from 'three';

/**
 * The realistic picture (Settings › Interface): what a renderer adds after the scene is drawn, for
 * the Rings drive on a machine with a graphics card.
 *
 *  - Ambient occlusion: where two surfaces meet (a trunk and the ground, the car and the deck, the
 *    folds of a rock) less of the sky's light gets in, so the corner is darker. Worked out from the
 *    depth of the picture at half its size, smoothed without crossing an edge.
 *  - Bloom: what is very bright and coloured (the rings, the boost's flame, the lamps) spills a soft
 *    glow over what is next to it, as in a lens.
 *  - A slight darkening of the corners of the picture.
 *
 * The scene itself is drawn exactly as without it, by the same shaders: the target it is drawn into
 * says it is the screen (`isXRRenderTarget`), so three.js keeps each material's tone mapping (the
 * grade of grade.ts) and sRGB output where it would otherwise leave them to a later pass and compile
 * every material a second time. Turning the setting on or off therefore compiles nothing but the few
 * small shaders of this file, and the effects are laid over the colours the screen would have shown.
 * The target is multisampled, as the canvas is, so the edges stay clean.
 *
 * Far things take less of all this the deeper they stand in the fog, and what has the colour of the
 * fog (the sky, the far mountains) does not glow.
 */
export interface RealisticLook {
  /** How far round a point its occlusion is looked for (u). */
  aoRadius: number;
  /** How dark a fully closed corner gets: 0 for none. */
  aoStrength: number;
  /** Brightness (linear, 0..1) from which a colour starts to glow, and the width of the soft start. */
  bloomThreshold: number;
  bloomKnee: number;
  bloomStrength: number;
  /** How much of its glow a bright colourless surface (a white cloud, a pale deck) keeps: 0..1. */
  bloomWhite: number;
  /** How dark the corners of the picture get: 0 for none. */
  vignette: number;
  /** How much deeper the sky is overhead than at the horizon: 0 for one flat colour, as the simulator room has it (the owner keeps its sky as it is). */
  sky: number;
}

export const REALISTIC_LOOK: RealisticLook = { aoRadius: 2.2, aoStrength: 1, bloomThreshold: 0.8, bloomKnee: 0.15, bloomStrength: 0.6, bloomWhite: 0.1, vignette: 0.22, sky: 0 };

/** Sizes of glow, each half the one before: the first is half the picture. */
const BLOOM_LEVELS = 5;
const AO_SAMPLES = 12;
const MSAA = 4;

const VERT = /* glsl */`
in vec3 position;
out vec2 vUv;
void main() {
	vUv = position.xy * 0.5 + 0.5;
	gl_Position = vec4( position.xy, 0.0, 1.0 );
}`;

const HEAD = /* glsl */`
precision highp float;
precision highp sampler2D;
in vec2 vUv;
out vec4 fragColor;
`;

const COLOUR = /* glsl */`
vec3 toLinear( vec3 c ) { return mix( c / 12.92, pow( ( c + 0.055 ) / 1.055, vec3( 2.4 ) ), step( vec3( 0.04045 ), c ) ); }
vec3 toScreen( vec3 c ) { return mix( c * 12.92, 1.055 * pow( c, vec3( 1.0 / 2.4 ) ) - 0.055, step( vec3( 0.0031308 ), c ) ); }
float noise( vec2 p ) { return fract( 52.9829189 * fract( dot( p, vec2( 0.06711056, 0.00583715 ) ) ) ); }
`;

/** Distance from the camera, kept in two bytes beside the occlusion: its square root, so the near ground has the finer steps. */
const DEPTH_KEY = /* glsl */`
vec2 packKey( float k ) { float hi = floor( k * 255.0 ) / 255.0; return vec2( hi, ( k - hi ) * 255.0 ); }
float unpackKey( vec2 gb ) { return gb.x + gb.y / 255.0; }
`;

const AO = HEAD + COLOUR + DEPTH_KEY + /* glsl */`
uniform sampler2D tDepth;
uniform mat4 proj;
uniform mat4 projInv;
uniform vec2 texel;
uniform float radius;
uniform float far;
// The point of the scene seen in one pixel of the depth: at the middle of that pixel, so place and depth go together.
vec3 viewOf( ivec2 c ) {
	c = clamp( c, ivec2( 0 ), textureSize( tDepth, 0 ) - 1 );
	vec2 uv = ( vec2( c ) + 0.5 ) * texel;
	vec4 p = projInv * vec4( uv * 2.0 - 1.0, texelFetch( tDepth, c, 0 ).r * 2.0 - 1.0, 1.0 );
	return p.xyz / p.w;
}
void main() {
	ivec2 here = ivec2( gl_FragCoord.xy ) * 2;
	if ( texelFetch( tDepth, here, 0 ).r >= 0.99999 ) { fragColor = vec4( 1.0 ); return; }
	vec3 P = viewOf( here );
	// The face's normal from its own depth: on each axis, the neighbour that is on the same face.
	vec3 l = viewOf( here - ivec2( 1, 0 ) ), r = viewOf( here + ivec2( 1, 0 ) );
	vec3 b = viewOf( here - ivec2( 0, 1 ) ), t = viewOf( here + ivec2( 0, 1 ) );
	vec3 dx = abs( l.z - P.z ) < abs( r.z - P.z ) ? P - l : r - P;
	vec3 dy = abs( b.z - P.z ) < abs( t.z - P.z ) ? P - b : t - P;
	vec3 N = normalize( cross( dx, dy ) );
	float dist = - P.z;
	float reach = min( radius * proj[ 1 ][ 1 ] * 0.5 / dist, 0.14 );
	float aspect = proj[ 1 ][ 1 ] / proj[ 0 ][ 0 ];
	float turn = noise( gl_FragCoord.xy ) * 6.2831853;
	float bias = 0.012 + dist * 0.0022;
	float r2 = radius * radius, sum = 0.0;
	for ( int i = 0; i < SAMPLES; i ++ ) {
		float a = ( float( i ) + 0.5 ) / float( SAMPLES );
		float angle = a * 6.2831853 * 3.0 + turn;
		vec2 off = vec2( cos( angle ), sin( angle ) ) * a * reach;
		off.x /= aspect;
		vec3 v = viewOf( here + ivec2( round( off / texel ) ) ) - P;
		float vv = dot( v, v ), vn = dot( v, N );
		float f = max( r2 - vv, 0.0 );
		sum += f * f * f * max( ( vn - bias ) / ( vv + 0.01 ), 0.0 );
	}
	float ao = max( 0.0, 1.0 - sum * 5.0 / ( r2 * r2 * r2 * float( SAMPLES ) ) );
	// Too small on screen to tell a corner from the noise: leave it open.
	ao = mix( 1.0, ao, smoothstep( 0.002, 0.008, reach ) );
	fragColor = vec4( ao, packKey( sqrt( min( dist / far, 1.0 ) ) ), 1.0 );
}`;

const AO_BLUR = HEAD + DEPTH_KEY + /* glsl */`
uniform sampler2D tAo;
uniform vec2 dir;
void main() {
	vec4 c = texture( tAo, vUv );
	float key = unpackKey( c.gb );
	float sum = c.r * 0.2270, total = 0.2270;
	float w[ 4 ] = float[ 4 ]( 0.1946, 0.1216, 0.0541, 0.0162 );
	for ( int i = 0; i < 4; i ++ ) {
		for ( int side = -1; side <= 1; side += 2 ) {
			vec4 s = texture( tAo, vUv + dir * float( ( i + 1 ) * side ) );
			// The same surface: the key is a square root, so a step in it is a share of the distance.
			float same = max( 0.0, 1.0 - abs( unpackKey( s.gb ) - key ) / ( key * 0.012 + 0.00004 ) );
			sum += s.r * w[ i ] * same;
			total += w[ i ] * same;
		}
	}
	fragColor = vec4( sum / total, c.gb, 1.0 );
}`;

const BRIGHT = HEAD + COLOUR + /* glsl */`
uniform sampler2D tScene;
uniform vec2 texel;
uniform vec3 fogColor;
uniform vec3 look; // threshold, knee, white
vec3 glow( vec2 uv ) {
	vec3 s = texture( tScene, uv ).rgb;
	// What has the fog's colour is the sky, or stands deep in it.
	float clear = smoothstep( 0.05, 0.22, distance( s, fogColor ) );
	vec3 c = toLinear( s );
	float top = max( c.r, max( c.g, c.b ) ), low = min( c.r, min( c.g, c.b ) );
	float w = smoothstep( look.x - look.y, look.x + look.y, top );
	w *= mix( look.z, 1.0, smoothstep( 0.4, 0.8, ( top - low ) / max( top, 0.0001 ) ) );
	return c * w * clear;
}
void main() {
	fragColor = vec4( ( glow( vUv + texel * vec2( -1.0, -1.0 ) ) + glow( vUv + texel * vec2( 1.0, -1.0 ) ) + glow( vUv + texel * vec2( -1.0, 1.0 ) ) + glow( vUv + texel * vec2( 1.0, 1.0 ) ) ) * 0.25, 1.0 );
}`;

const DOWN = HEAD + /* glsl */`
uniform sampler2D tSrc;
uniform vec2 texel;
void main() {
	vec3 c = texture( tSrc, vUv ).rgb * 4.0;
	c += texture( tSrc, vUv + texel * vec2( -1.0, -1.0 ) ).rgb + texture( tSrc, vUv + texel * vec2( 1.0, -1.0 ) ).rgb;
	c += texture( tSrc, vUv + texel * vec2( -1.0, 1.0 ) ).rgb + texture( tSrc, vUv + texel * vec2( 1.0, 1.0 ) ).rgb;
	fragColor = vec4( c / 8.0, 1.0 );
}`;

const UP = HEAD + /* glsl */`
uniform sampler2D tSrc;
uniform vec2 texel;
void main() {
	vec3 c = texture( tSrc, vUv + texel * vec2( -2.0, 0.0 ) ).rgb + texture( tSrc, vUv + texel * vec2( 2.0, 0.0 ) ).rgb;
	c += texture( tSrc, vUv + texel * vec2( 0.0, -2.0 ) ).rgb + texture( tSrc, vUv + texel * vec2( 0.0, 2.0 ) ).rgb;
	c += ( texture( tSrc, vUv + texel * vec2( -1.0, 1.0 ) ).rgb + texture( tSrc, vUv + texel * vec2( 1.0, 1.0 ) ).rgb ) * 2.0;
	c += ( texture( tSrc, vUv + texel * vec2( -1.0, -1.0 ) ).rgb + texture( tSrc, vUv + texel * vec2( 1.0, -1.0 ) ).rgb ) * 2.0;
	fragColor = vec4( c / 12.0, 1.0 );
}`;

const FINAL = HEAD + COLOUR + DEPTH_KEY + /* glsl */`
uniform sampler2D tScene;
uniform sampler2D tDepth;
uniform sampler2D tAo;
uniform sampler2D tBloom;
uniform mat4 projInv;
uniform vec2 aoSize;
uniform vec2 fog; // near, far
uniform float far;
uniform vec3 look; // occlusion, bloom, vignette
uniform mat3 camTurn;
uniform float sky;
void main() {
	vec3 c = toLinear( texture( tScene, vUv ).rgb );
	float depth = texture( tDepth, vUv ).r;
	if ( depth < 0.99999 ) {
		vec4 p = projInv * vec4( vUv * 2.0 - 1.0, depth * 2.0 - 1.0, 1.0 );
		float dist = - p.z / p.w, key = sqrt( min( dist / far, 1.0 ) );
		// The occlusion was worked out at half the size: of the four values round this point, those of its own surface.
		vec2 at = vUv * aoSize - 0.5, f = fract( at ), base = ( floor( at ) + 0.5 ) / aoSize;
		float sum = 0.0, total = 0.0;
		for ( int i = 0; i < 4; i ++ ) {
			vec2 o = vec2( float( i & 1 ), float( i >> 1 ) );
			vec4 s = texture( tAo, base + o / aoSize );
			float w = ( o.x > 0.5 ? f.x : 1.0 - f.x ) * ( o.y > 0.5 ? f.y : 1.0 - f.y );
			w *= 1.0 / ( 0.02 + abs( unpackKey( s.gb ) - key ) / ( key * 0.012 + 0.00004 ) );
			sum += s.r * w;
			total += w;
		}
		float open = 1.0 - smoothstep( fog.x, fog.y, dist );
		c *= mix( 1.0, sum / max( total, 0.0001 ), look.x * open * open );
	} else {
		// The sky: at the horizon it is the colour the far things melt into, and overhead it is deeper. A filter over
		// what is drawn there (the far rows, the sparks), so they keep their place in it.
		vec4 p = projInv * vec4( vUv * 2.0 - 1.0, 1.0, 1.0 );
		vec3 dir = normalize( camTurn * ( p.xyz / p.w ) );
		c *= mix( vec3( 1.0 ), vec3( 0.48, 0.55, 0.7 ), smoothstep( 0.08, 0.8, dir.y ) * sky );
	}
	vec3 glow = texture( tBloom, vUv ).rgb * look.y;
	c = 1.0 - ( 1.0 - min( c, vec3( 1.0 ) ) ) * ( 1.0 - min( glow, vec3( 1.0 ) ) );
	vec2 q = vUv - 0.5;
	c *= 1.0 - look.z * smoothstep( 0.25, 1.0, dot( q, q ) * 2.0 );
	// A grain of less than one step of the screen, so a soft glow does not show as bands.
	fragColor = vec4( toScreen( c ) + ( noise( gl_FragCoord.xy ) - 0.5 ) / 255.0, 1.0 );
}`;

const pass = (fragmentShader: string, uniforms: Record<string, THREE.IUniform>, more: THREE.ShaderMaterialParameters = {}): THREE.RawShaderMaterial =>
  new THREE.RawShaderMaterial({ glslVersion: THREE.GLSL3, vertexShader: VERT, fragmentShader, uniforms, depthTest: false, depthWrite: false, blending: THREE.NoBlending, toneMapped: false, ...more });

export class RealisticPass {
  look: RealisticLook = { ...REALISTIC_LOOK };
  private scene: THREE.WebGLRenderTarget;
  private ao: THREE.WebGLRenderTarget;
  private aoSmooth: THREE.WebGLRenderTarget;
  private bloom: THREE.WebGLRenderTarget[] = [];
  private quad: THREE.Mesh;
  private stage = new THREE.Scene();
  private still = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private width = 0;
  private height = 0;
  private aoMat = pass(AO, { tDepth: { value: null }, proj: { value: new THREE.Matrix4() }, projInv: { value: new THREE.Matrix4() }, texel: { value: new THREE.Vector2() }, radius: { value: 1 }, far: { value: 1 } }, { defines: { SAMPLES: AO_SAMPLES } });
  private blurMat = pass(AO_BLUR, { tAo: { value: null }, dir: { value: new THREE.Vector2() } });
  private brightMat = pass(BRIGHT, { tScene: { value: null }, texel: { value: new THREE.Vector2() }, fogColor: { value: new THREE.Vector3() }, look: { value: new THREE.Vector3() } });
  private downMat = pass(DOWN, { tSrc: { value: null }, texel: { value: new THREE.Vector2() } });
  private upMat = pass(UP, { tSrc: { value: null }, texel: { value: new THREE.Vector2() } }, { blending: THREE.CustomBlending, blendEquation: THREE.AddEquation, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, transparent: true });
  private finalMat = pass(FINAL, { tScene: { value: null }, tDepth: { value: null }, tAo: { value: null }, tBloom: { value: null }, projInv: { value: new THREE.Matrix4() }, aoSize: { value: new THREE.Vector2() }, fog: { value: new THREE.Vector2() }, far: { value: 1 }, look: { value: new THREE.Vector3() }, camTurn: { value: new THREE.Matrix3() }, sky: { value: 0 } });
  private readonly fogColor = new THREE.Color();

  /** The glow is kept in half floats where the graphics card can draw into them, and in bytes where not. */
  constructor(renderer: THREE.WebGLRenderer) {
    const fine = renderer.extensions.has('EXT_color_buffer_half_float') || renderer.extensions.has('EXT_color_buffer_float');
    const depth = new THREE.DepthTexture(1, 1);
    depth.type = THREE.UnsignedIntType;
    depth.minFilter = depth.magFilter = THREE.NearestFilter;
    this.scene = new THREE.WebGLRenderTarget(1, 1, { samples: MSAA, depthTexture: depth, colorSpace: THREE.SRGBColorSpace, generateMipmaps: false });
    // Drawn into as the screen is: each material keeps its tone mapping and its sRGB output, and so its shader.
    (this.scene as unknown as { isXRRenderTarget: boolean }).isXRRenderTarget = true;
    // The bytes are kept as the materials write them, already in sRGB: three.js asks as much of the multisampled
    // buffer of such a target, and the texture it is resolved into has to be of the same kind.
    this.scene.texture.internalFormat = 'RGBA8';
    const small = { depthBuffer: false, generateMipmaps: false };
    this.ao = new THREE.WebGLRenderTarget(1, 1, small);
    this.aoSmooth = new THREE.WebGLRenderTarget(1, 1, small);
    for (let i = 0; i < BLOOM_LEVELS; i++) this.bloom.push(new THREE.WebGLRenderTarget(1, 1, { ...small, type: fine ? THREE.HalfFloatType : THREE.UnsignedByteType }));
    const tri = new THREE.BufferGeometry();
    tri.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3));
    this.quad = new THREE.Mesh(tri, this.finalMat);
    this.quad.frustumCulled = false;
    this.stage.add(this.quad);
  }

  private resize(w: number, h: number): void {
    if (w === this.width && h === this.height) return;
    this.width = w; this.height = h;
    this.scene.setSize(w, h);
    const hw = Math.max(1, w >> 1), hh = Math.max(1, h >> 1);
    this.ao.setSize(hw, hh);
    this.aoSmooth.setSize(hw, hh);
    this.bloom.forEach((t, i) => t.setSize(Math.max(1, w >> (i + 1)), Math.max(1, h >> (i + 1))));
  }

  private draw(renderer: THREE.WebGLRenderer, material: THREE.Material, into: THREE.WebGLRenderTarget | null): void {
    this.quad.material = material;
    renderer.setRenderTarget(into);
    renderer.render(this.stage, this.still);
  }

  /** Draw `scene` from `camera` to the screen, into the viewport the renderer is set to, with the effects over it. */
  render(renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.PerspectiveCamera): void {
    const size = renderer.getDrawingBufferSize(new THREE.Vector2());
    this.resize(size.x, size.y);
    const look = this.look, fog = scene.fog instanceof THREE.Fog ? scene.fog : null;

    renderer.setRenderTarget(this.scene);
    renderer.clear();
    renderer.render(scene, camera);

    const ao = this.aoMat.uniforms;
    ao.tDepth.value = this.scene.depthTexture;
    ao.proj.value.copy(camera.projectionMatrix);
    ao.projInv.value.copy(camera.projectionMatrixInverse);
    ao.texel.value.set(1 / this.width, 1 / this.height);
    ao.radius.value = look.aoRadius;
    ao.far.value = camera.far;
    this.draw(renderer, this.aoMat, this.ao);
    const blur = this.blurMat.uniforms;
    blur.tAo.value = this.ao.texture;
    blur.dir.value.set(1 / this.ao.width, 0);
    this.draw(renderer, this.blurMat, this.aoSmooth);
    blur.tAo.value = this.aoSmooth.texture;
    blur.dir.value.set(0, 1 / this.ao.height);
    this.draw(renderer, this.blurMat, this.ao);

    const bright = this.brightMat.uniforms;
    bright.tScene.value = this.scene.texture;
    bright.texel.value.set(1 / this.width, 1 / this.height);
    // The colour the far things melt into, as the screen shows it.
    this.fogColor.copy(fog ? fog.color : renderer.getClearColor(this.fogColor)).convertLinearToSRGB();
    bright.fogColor.value.set(this.fogColor.r, this.fogColor.g, this.fogColor.b);
    bright.look.value.set(look.bloomThreshold, look.bloomKnee, look.bloomWhite);
    this.draw(renderer, this.brightMat, this.bloom[0]);
    for (let i = 1; i < BLOOM_LEVELS; i++) {
      this.downMat.uniforms.tSrc.value = this.bloom[i - 1].texture;
      this.downMat.uniforms.texel.value.set(1 / this.bloom[i - 1].width, 1 / this.bloom[i - 1].height);
      this.draw(renderer, this.downMat, this.bloom[i]);
    }
    for (let i = BLOOM_LEVELS - 1; i > 0; i--) {
      this.upMat.uniforms.tSrc.value = this.bloom[i].texture;
      this.upMat.uniforms.texel.value.set(0.5 / this.bloom[i].width, 0.5 / this.bloom[i].height);
      this.draw(renderer, this.upMat, this.bloom[i - 1]);
    }

    const fin = this.finalMat.uniforms;
    fin.tScene.value = this.scene.texture;
    fin.tDepth.value = this.scene.depthTexture;
    fin.tAo.value = this.ao.texture;
    fin.tBloom.value = this.bloom[0].texture;
    fin.projInv.value.copy(camera.projectionMatrixInverse);
    fin.aoSize.value.set(this.ao.width, this.ao.height);
    fin.fog.value.set(fog ? fog.near : 1e6, fog ? fog.far : 2e6);
    fin.far.value = camera.far;
    fin.look.value.set(look.aoStrength, look.bloomStrength / BLOOM_LEVELS, look.vignette);
    fin.camTurn.value.setFromMatrix4(camera.matrixWorld);
    fin.sky.value = look.sky;
    this.draw(renderer, this.finalMat, null);
  }

  dispose(): void {
    for (const t of [this.scene, this.ao, this.aoSmooth, ...this.bloom]) t.dispose();
    for (const m of [this.aoMat, this.blurMat, this.brightMat, this.downMat, this.upMat, this.finalMat]) m.dispose();
    this.quad.geometry.dispose();
  }
}
