import java.awt.*;
import java.awt.image.BufferedImage;
public class TileVerticalCoverageOracle {
  public static void main(String[] args) {
    BufferedImage left = new BufferedImage(32,32,BufferedImage.TYPE_INT_ARGB), right = new BufferedImage(32,32,BufferedImage.TYPE_INT_ARGB);
    for(int y=0;y<32;y++)for(int x=0;x<32;x++){left.setRGB(x,y,0x80ff0000);right.setRGB(x,y,0x800000ff);}
    for(int w:new int[]{319,501,777,913,1111,1365,1537}) {
      double z=w/1664.0; int offset=0;
      for(int x=64;x<1664;x+=64) {
        double seam=x*z; if(Math.abs(seam-Math.floor(seam)-.5)>1e-8)continue;
        BufferedImage out=new BufferedImage(w,w + 100,BufferedImage.TYPE_INT_RGB);Graphics2D g=out.createGraphics();g.setColor(Color.WHITE);g.fillRect(0,0,w,w + 100);g.translate(0,offset);g.scale(z,z);
        g.drawImage(left,0,x-64,64,64,null);g.drawImage(right,0,x,64,64,null);g.dispose();
        System.out.printf("%d,%d,%08x%n",w,x,out.getRGB(5,(int)Math.floor(seam) + offset));
      }
    }
  }
}
