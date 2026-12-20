"""Head pose angles against faces projected from known angles."""
from types import SimpleNamespace

import numpy as np
import pytest

from app.services.visual_analyzer import _estimate_head_pose_from_landmarks

W, H = 640, 360
IDS = [1, 152, 33, 263, 61, 291]
FACE = np.array([(0, 0, 0), (0, -330, -65), (-225, 170, -135), (225, 170, -135),
                 (-150, -150, -125), (150, -150, -125)], float)


def project(down, yaw, roll, depth=4000.0, noise=0.0, rng=None):
    """Landmarks of a face turned by the given degrees (`down` > 0: nose drops)."""
    x, y, z = np.radians([down, yaw, roll])
    rx = np.array([[1, 0, 0], [0, np.cos(x), -np.sin(x)], [0, np.sin(x), np.cos(x)]])
    ry = np.array([[np.cos(y), 0, np.sin(y)], [0, 1, 0], [-np.sin(y), 0, np.cos(y)]])
    rz = np.array([[np.cos(z), -np.sin(z), 0], [np.sin(z), np.cos(z), 0], [0, 0, 1]])
    pts = (rz @ ry @ rx @ np.diag([1.0, -1.0, -1.0]) @ FACE.T).T + [200, -300, depth]
    uv = np.column_stack([W * pts[:, 0] / pts[:, 2] + W / 2, W * pts[:, 1] / pts[:, 2] + H / 2])
    if noise:
        uv = uv + rng.normal(0, noise, uv.shape)
    return {i: SimpleNamespace(x=u / W, y=v / H) for i, (u, v) in zip(IDS, uv)}


@pytest.mark.parametrize("down, yaw, roll", [(0, 0, 0), (20, 0, 0), (-20, 0, 0), (0, 25, 0), (10, -25, 8)])
def test_known_angles_are_recovered(down, yaw, roll):
    pitch, got_yaw, got_roll = _estimate_head_pose_from_landmarks(project(down, yaw, roll), W, H)
    assert (pitch, got_yaw, got_roll) == pytest.approx((-down, yaw, roll), abs=0.5)


def test_looking_down_is_negative_pitch():
    """Eye contact reads pitch below the baseline as looking down."""
    lm = project(25, 0, 0)
    assert _estimate_head_pose_from_landmarks(lm, W, H)[0] < -12


def test_small_noisy_faces_never_flip():
    """A distant face used to come out upside down, 180 degrees off."""
    rng = np.random.default_rng(1)
    for _ in range(200):
        angles = (rng.uniform(-20, 20), rng.uniform(-30, 30), rng.uniform(-10, 10))
        pitch, yaw, roll = _estimate_head_pose_from_landmarks(project(*angles, depth=8000, noise=0.4, rng=rng), W, H)
        assert max(abs(-pitch - angles[0]), abs(yaw - angles[1]), abs(roll - angles[2])) < 15
