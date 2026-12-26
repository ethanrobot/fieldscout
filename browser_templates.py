"""Regenerate the browser's small OCR bank after running broadcast.py."""
import base64
import json
from pathlib import Path
import numpy as np

root = Path(__file__).parent


def encode(image):
    if image.dtype != np.uint8:
        image = np.rint(image * 255).astype('uint8')
    return base64.b64encode(image.tobytes()).decode('ascii')


with np.load(root/'glyphs.npz') as bank:
    templates = dict(digits=[encode(g) for g in bank['digits']],
                     teams=[sorted(set(map(encode, variants))) for variants in bank['team'].transpose(1,0,2,3)],
                     sep=encode(bank['sep']), phases=[encode(g) for g in bank['phases']])
(root/'src/vision/templates.json').write_text(json.dumps(templates, separators=(',', ':')), encoding='ascii')
