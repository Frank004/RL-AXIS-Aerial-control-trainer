import * as THREE from 'three';

/**
 * Colour grade: a little more saturation and contrast, cool shadows, warm lights and a soft
 * shoulder in place of the hard clip at white.
 *
 * It runs inside a material's own shader, through three.js's custom tone mapping hook, so it needs
 * no extra pass and no off-screen buffer, and the canvas keeps its antialiasing. It is for what is
 * modelled and lit as an object: the cars, the decks, the rings, the pieces (the standard material).
 * Unlit materials (ghost, zones, outlines, guide marks) skip it: their colours are signals the
 * player reads. The scenery of a map skips it too: its colours are painted face by face and show as
 * painted. The fog is mixed in after this step, so far scenery still melts into the clear colour.
 *
 * A map lays its own grade over this one (`Grade`): an exposure, a filter on the dark parts of the
 * picture and one on the bright parts, and a little more or less saturation and contrast. That part
 * the scenery takes as well (`gradedByMap`), so the whole lit picture moves together. Each of its
 * steps is written as "times one" or "plus nothing" at its neutral value, so in the simulator room
 * the picture is what it is without them, to the last bit.
 */
const HOOK = 'vec3 CustomToneMapping( vec3 color ) { return color; }';
const GRADE = /* glsl */`
uniform vec4 gradeDark;
uniform vec4 gradeBright;
vec3 MapGrade( vec3 color ) {
	float grey = dot( color, vec3( 0.2126, 0.7152, 0.0722 ) );
	float lit = min( grey * 1.8, 1.0 );
	color = max( vec3( 0.0 ), color + ( color - vec3( grey ) ) * gradeDark.a );
	color *= gradeDark.rgb + ( gradeBright.rgb - gradeDark.rgb ) * lit;
	return color * ( 1.0 + gradeBright.a * ( lit - 0.5 ) );
}
vec3 CustomToneMapping( vec3 color ) {
	#if defined( STANDARD )
		color *= toneMappingExposure;
		float luma = dot( color, vec3( 0.2126, 0.7152, 0.0722 ) );
		color = max( vec3( 0.0 ), mix( vec3( luma ), color, 1.05 ) );
		color *= mix( vec3( 0.93, 0.98, 1.08 ), vec3( 1.05, 1.01, 0.95 ), min( luma * 1.8, 1.0 ) );
		color *= 0.93 + 0.14 * min( luma * 2.0, 1.0 );
		color = MapGrade( color );
		vec3 over = max( color - 0.76, vec3( 0.0 ) );
		color = min( color, vec3( 0.76 ) ) + over / ( 1.0 + over / 0.24 );
	#elif defined( MAP_GRADE )
		color = MapGrade( color * toneMappingExposure );
	#endif
	return color;
}`;

/** What a map lays over the grade. The neutral values (`NO_GRADE`) leave the picture as it is. */
export interface Grade {
  /** How bright the lit picture is developed: 1 as it is. */
  exposure: number;
  /** Saturation and contrast added to the grade's own: 0 for none, and a few hundredths are plenty. */
  saturation: number;
  contrast: number;
  /** A colour filter over the dark parts of the picture and one over the bright parts: white for none. */
  tintDark: number;
  tintBright: number;
}

export const NO_GRADE: Grade = { exposure: 1, saturation: 0, contrast: 0, tintDark: 0xffffff, tintBright: 0xffffff };

/**
 * The map's grade as the shaders read it: filter (rgb) and saturation, filter and contrast. three.js
 * gives each material a copy of its shader's uniforms, but hands a typed array on as it is, so every
 * lit material reads these two and a change reaches them all on the next frame.
 */
const dark = new Float32Array([1, 1, 1, 0]), bright = new Float32Array([1, 1, 1, 0]);
const LIT = ['standard', 'physical', 'lambert'];

const filter = (hex: number, out: Float32Array) => { out[0] = ((hex >> 16) & 255) / 255; out[1] = ((hex >> 8) & 255) / 255; out[2] = (hex & 255) / 255; };

/** Turn the grade on for a renderer. The shader chunk is patched once; later calls find it done. */
export function installGrade(renderer: THREE.WebGLRenderer): void {
  const chunk = THREE.ShaderChunk as Record<string, string>;
  chunk.tonemapping_pars_fragment = chunk.tonemapping_pars_fragment.replace(HOOK, GRADE);
  for (const id of LIT) Object.assign(THREE.ShaderLib[id].uniforms, { gradeDark: { value: dark }, gradeBright: { value: bright } });
  renderer.toneMapping = THREE.CustomToneMapping;
}

/**
 * Have a material that the grade skips (a map's scenery) take the map's own part of it. three.js marks
 * only the standard material before this step of the shader, so any other has to say so itself.
 */
export function gradedByMap<T extends THREE.Material>(material: T): T {
  material.defines = { ...material.defines, MAP_GRADE: '' };
  return material;
}

/** Lay a map's grade over the picture from the next frame on. Only numbers the shaders already read change. */
export function setGrade(renderer: { toneMappingExposure: number }, g: Grade): void {
  renderer.toneMappingExposure = g.exposure;
  filter(g.tintDark, dark); dark[3] = g.saturation;
  filter(g.tintBright, bright); bright[3] = g.contrast;
}
