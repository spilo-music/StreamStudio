use objc2::{rc::Retained, runtime::AnyObject};
use objc2_core_image::CIImage;
use objc2_foundation::{NSData, NSDictionary, NSNumber, NSString};

#[derive(serde::Deserialize, Debug, Clone, Copy, PartialEq)]
#[serde(default)]
pub struct Color {
    pub key: u8,
    pub strength: f64,
    pub brightness: f64,
    pub contrast: f64,
    pub saturation: f64,
}
impl Default for Color {
    fn default() -> Self {
        Self {
            key: 0,
            strength: 50.,
            brightness: 0.,
            contrast: 100.,
            saturation: 100.,
        }
    }
}
impl Color {
    pub fn valid(self) -> bool {
        self.key <= 2
            && (0.0..=100.).contains(&self.strength)
            && self.brightness.abs() <= 100.
            && [self.contrast, self.saturation]
                .iter()
                .all(|v| (0.0..=200.).contains(v))
    }
}
type Params = Retained<NSDictionary<NSString, AnyObject>>;
#[derive(Default)]
pub struct Filters {
    settings: Color,
    cube: Option<Params>,
    controls: Option<Params>,
}
impl Filters {
    pub fn apply(&mut self, settings: Color, mut image: Retained<CIImage>) -> Retained<CIImage> {
        if self.settings != settings {
            if self.settings.key != settings.key || self.settings.strength != settings.strength {
                self.cube = (settings.key != 0).then(|| cube(settings));
            }
            self.settings = settings;
            self.controls = ([settings.brightness, settings.contrast, settings.saturation]
                != [0., 100., 100.])
            .then(|| {
                let keys =
                    ["inputBrightness", "inputContrast", "inputSaturation"].map(NSString::from_str);
                let values = [settings.brightness, settings.contrast, settings.saturation]
                    .map(|v| NSNumber::numberWithDouble(v / 100.));
                NSDictionary::from_slices(
                    &keys.each_ref().map(|k| &**k),
                    &values.each_ref().map(|v| &**v as &AnyObject),
                )
            });
        }
        // SAFETY: immutable Core Image filter dictionaries use documented key and value types.
        unsafe {
            for (name, params) in [
                ("CIColorCube", &self.cube),
                ("CIColorControls", &self.controls),
            ] {
                if let Some(params) = params {
                    image = image.imageByApplyingFilter_withInputParameters(
                        &NSString::from_str(name),
                        params,
                    )
                }
            }
        }
        image
    }
}
fn cube(settings: Color) -> Params {
    const N: u32 = 32;
    let mut data = Vec::with_capacity((N * N * N * 16) as usize);
    for b in 0..N {
        for g in 0..N {
            for r in 0..N {
                let [r, g, b] = [r, g, b].map(|c| c as f32 / (N - 1) as f32);
                let dominance = if settings.key == 1 {
                    g - r.max(b)
                } else {
                    b - r.max(g)
                };
                let alpha =
                    ((0.82 - settings.strength as f32 * 0.007 - dominance) / 0.12).clamp(0., 1.);
                for v in [r * alpha, g * alpha, b * alpha, alpha] {
                    data.extend_from_slice(&v.to_ne_bytes());
                }
            }
        }
    }
    let size = NSNumber::numberWithUnsignedInt(N);
    let bytes = NSData::from_vec(data);
    NSDictionary::from_slices(
        &[
            &*NSString::from_str("inputCubeDimension"),
            &*NSString::from_str("inputCubeData"),
        ],
        &[&*size as &AnyObject, &*bytes as &AnyObject],
    )
}
