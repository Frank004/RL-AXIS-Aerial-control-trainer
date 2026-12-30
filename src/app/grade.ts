import * as THREE from 'three';

/**
 * Colour grade: a little more saturation and contrast, cool shadows, warm lights and a soft
 * shoulder in place of the hard clip at white.
 *
 * It runs inside the lit materials' own shader, through three.js's custom tone mapping hook, so it
 * needs no extra pass and no off-screen buffer, and the canvas keeps its antialiasing. Unlit
 * materials (ghost, zones, outlines, guide marks) skip it: their colours are signals the player
 * reads. The fog is mixed in after this step, so far scenery still melts into the clear colour.
 */
const HOOK = 'vec3 CustomToneMapping( vec3 color ) { return color; }';
const GRADE = /* glsl */`
vec3 CustomToneMapping( vec3 color ) {
	#if defined( STANDARD ) || defined( LAMBERT )
		color *= toneMappingExposure;
		float luma = dot( color, vec3( 0.2126, 0.7152, 0.0722 ) );
		color = max( vec3( 0.0 ), mix( vec3( luma ), color, 1.05 ) );
		color *= mix( vec3( 0.93, 0.98, 1.08 ), vec3( 1.05, 1.01, 0.95 ), smoothstep( 0.0, 0.55, luma ) );
		color = 0.18 * pow( color / 0.18, vec3( 1.08 ) );
		vec3 over = max( color - 0.76, vec3( 0.0 ) );
		color = min( color, vec3( 0.76 ) ) + over / ( 1.0 + over / 0.24 );
	#endif
	return color;
}`;

/** Turn the grade on for a renderer. The shader chunk is patched once; later calls find it done. */
export function installGrade(renderer: THREE.WebGLRenderer): void {
  const chunk = THREE.ShaderChunk as Record<string, string>;
  chunk.tonemapping_pars_fragment = chunk.tonemapping_pars_fragment.replace(HOOK, GRADE);
  renderer.toneMapping = THREE.CustomToneMapping;
}
