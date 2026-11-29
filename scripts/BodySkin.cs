using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Web.Script.Serialization;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Media;
using System.Windows.Media.Imaging;
using System.Windows.Media.Media3D;

// The authoring file bakes forward kinematics into rest-space affine matrices.
// Runtime interpolation, skin weights, projection and atlas registration match the web client.
public sealed class DragonBodySkin
{
    public sealed class Layer {
        public string name { get; set; }
        public int[] rect { get; set; }
        public int[] atlas { get; set; }
        public int cols { get; set; }
        public double[][] vertices { get; set; }
    }
    public sealed class Clip {
        public double period { get; set; }
        public double[][][] frames { get; set; }
    }
    public sealed class Rig {
        public int size { get; set; }
        public Layer[] layers { get; set; }
        public Dictionary<string,Clip> clips { get; set; }
    }
    private sealed class Part {
        public Layer Layer;
        public MeshGeometry3D Mesh;
        public GeometryModel3D Model;
        public Material Paint;
    }
    private readonly Rig rig;
    private readonly List<Part> parts = new List<Part>();
    private readonly Stopwatch timer = Stopwatch.StartNew();
    private readonly double[][] matrices, from;
    private string lastClip;
    private double changed, last, clock;
    public readonly MatrixTransform Head = new MatrixTransform();

    public DragonBodySkin(Viewport3D view, string dataFile, BitmapSource atlas)
    {
        rig = new JavaScriptSerializer { MaxJsonLength = 8388608 }.Deserialize<Rig>(File.ReadAllText(dataFile));
        int bones = rig.clips["awake-idle"].frames[0].Length;
        matrices = new double[bones][];
        from = new double[bones][];
        for (int i=0; i<bones; i++) {
            matrices[i] = new double[] {1,0,0,1,0,0};
            from[i] = new double[6];
        }
        double half = rig.size/2.0;
        view.Camera = new OrthographicCamera(new Point3D(half,-half,2000), new Vector3D(0,0,-1), new Vector3D(0,1,0), rig.size);
        var group = new Model3DGroup();
        // White ambient lighting preserves the painted tones.
        group.Children.Add(new AmbientLight(Colors.White));
        foreach (var layer in rig.layers) {
            int[] a = layer.atlas, r = layer.rect;
            var crop = new CroppedBitmap(atlas,new Int32Rect(a[0],a[1],a[2],a[3]));
            crop.Freeze();
            var paint = new DiffuseMaterial(new ImageBrush(crop) { Stretch = Stretch.Fill });
            paint.Freeze();
            var mesh = new MeshGeometry3D();
            foreach (var v in layer.vertices) {
                mesh.TextureCoordinates.Add(new Point((v[0]-r[0])/r[2],(v[1]-r[1])/r[3]));
                mesh.Positions.Add(new Point3D(v[0],-v[1],parts.Count));
            }
            for (int i=0; i<layer.vertices.Length-layer.cols; i++) {
                if ((i+1)%layer.cols==0) continue;
                foreach(int n in new int[]{i,i+layer.cols,i+1, i+1,i+layer.cols,i+layer.cols+1})
                    mesh.TriangleIndices.Add(n);
            }
            mesh.TextureCoordinates.Freeze();
            mesh.TriangleIndices.Freeze();
            var model = new GeometryModel3D(mesh,paint);
            group.Children.Add(model);
            parts.Add(new Part { Layer=layer, Mesh=mesh, Model=model, Paint=paint });
        }
        view.Children.Add(new ModelVisual3D { Content=group });
    }

    public void Pose(string form, string activity, bool sleepy, double width)
    {
        string key=form+"-"+activity;
        Clip clip;
        if (!rig.clips.TryGetValue(key,out clip)) {
            key=form+"-idle";
            if (!rig.clips.TryGetValue(key,out clip)) clip=rig.clips["awake-idle"];
        }
        double now=timer.Elapsed.TotalSeconds;
        if (key!=lastClip) {
            for(int i=0;i<matrices.Length;i++) Array.Copy(matrices[i],from[i],6);
            changed=lastClip==null ? now-1 : now;
            lastClip=key;clock=0;
        }
        bool moving=SystemParameters.ClientAreaAnimation;
        if(moving) clock=(clock+Math.Min(.1,now-last)/clip.period)%1;
        last=now;
        double frame=clock*clip.frames.Length, f=frame-Math.Floor(frame);
        int idx=(int)frame;
        var a=clip.frames[idx];var b=clip.frames[(idx+1)%clip.frames.Length];
        double t=moving ? Math.Min(1,(now-changed)/.22) : 1;
        double smooth=t*t*(3-2*t);
        for(int i=0;i<matrices.Length;i++) for(int j=0;j<6;j++) {
            double dest=a[i][j]+(b[i][j]-a[i][j])*f;
            matrices[i][j]=from[i][j]+(dest-from[i][j])*smooth;
        }
        for(int z=0;z<parts.Count;z++) {
            var part=parts[z];
            if(part.Layer.name=="sleepFace") {
                part.Model.Material=sleepy ? part.Paint : null;
                if(!sleepy) continue;
            }
            // Replace the collection once per frame. Individual live-point changes
            // would schedule a separate WPF invalidation for every vertex.
            var positions=new Point3DCollection(part.Layer.vertices.Length);
            foreach(var v in part.Layer.vertices) {
                var m=matrices[(int)v[2]];var n=matrices[(int)v[3]];
                double x=v[0], y=v[1], w=v[4];
                double ax=m[0]*x+m[2]*y+m[4], ay=m[1]*x+m[3]*y+m[5];
                positions.Add(new Point3D(ax+w*(n[0]*x+n[2]*y+n[4]-ax),-(ay+w*(n[1]*x+n[3]*y+n[5]-ay)),z));
            }
            positions.Freeze();part.Mesh.Positions=positions;
        }
        var h=matrices[2];
        Head.Matrix=new Matrix(h[0],h[1],h[2],h[3],h[4]*width/rig.size,h[5]*width/rig.size);
    }
}
